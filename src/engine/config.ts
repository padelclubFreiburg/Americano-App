/** Konfiguration: Vorlagen, Import/Export im JSON-Format („HH:MM“), Prüfung (§4), Schnellerfassung. */
import { calcRounds, cutIntoSubWindows, groupRoundGeometry, isAvailable } from "./geometry";
import type { Geschlecht, Meldung, Spieler, TurnierConfig } from "./types";
import { deepClone, fold, toHHMM, toMin } from "./util";

export function defaultConfig(name = "Neues Turnier", datum = new Date().toISOString().slice(0, 10), seed = Date.now()): TurnierConfig {
  return {
    meta: { name, datum, seed },
    zeit: { start: 600, ende: 780, matchdauer_min: 12, wechselzeit_min: 0 },
    courts: [1, 2, 3],
    blockierte_fenster: [],
    scoring: { max_punkte_plausibilitaet: 40, mindest_runden_wertung: 3 },
    paarung: { levelAusgleich: false },
    gruppen: [],
    timeslots: [],
  };
}

/** Ergänzt fehlende Felder (ältere Exporte, Teil-Konfigurationen). Arbeitet auf Minuten. */
export function completeConfig(cfg: TurnierConfig): TurnierConfig {
  const c = deepClone(cfg);
  c.blockierte_fenster ??= [];
  c.gruppen ??= [];
  c.timeslots ??= [];
  c.courts ??= [1];
  const scoring: Partial<TurnierConfig["scoring"]> = c.scoring ?? {};
  c.scoring = { max_punkte_plausibilitaet: scoring.max_punkte_plausibilitaet ?? 40, mindest_runden_wertung: scoring.mindest_runden_wertung ?? 3 };
  const paarung: Partial<TurnierConfig["paarung"]> = c.paarung ?? {};
  c.paarung = { levelAusgleich: paarung.levelAusgleich ?? false };
  for (const t of c.timeslots) {
    const legacy = t as typeof t & { gruppe?: string };
    if (!t.gruppen) t.gruppen = legacy.gruppe != null ? [legacy.gruppe] : [];
    delete legacy.gruppe;
    t.zuteilung ??= "ausgleich";
  }
  return c;
}

/** Import: JSON mit „HH:MM“ (auch Exporte der alten App) → interne Minuten. */
export function normalizeConfig(raw: unknown): TurnierConfig {
  const cfg = deepClone(raw) as Record<string, any>;
  if (!cfg || typeof cfg !== "object" || !cfg.meta || !cfg.zeit) throw new Error("Keine gültige Turnier-Konfiguration (meta und zeit fehlen).");
  cfg.zeit.start = toMin(cfg.zeit.start);
  cfg.zeit.ende = toMin(cfg.zeit.ende);
  for (const b of cfg.blockierte_fenster ?? []) {
    b.von = toMin(b.von);
    b.bis = toMin(b.bis);
  }
  for (const g of cfg.gruppen ?? []) {
    delete g.accentColor;
    for (const p of g.spieler ?? []) {
      if (p.ab != null) p.ab = toMin(p.ab);
      if (p.bis != null) p.bis = toMin(p.bis);
    }
  }
  for (const t of cfg.timeslots ?? []) {
    t.von = toMin(t.von);
    t.bis = toMin(t.bis);
  }
  if (typeof cfg.meta.seed !== "number") cfg.meta.seed = Date.now();
  return completeConfig(cfg as TurnierConfig);
}

/** Export: interne Minuten → „HH:MM“ */
export function denormalizeConfig(cfg: TurnierConfig): unknown {
  const raw = deepClone(cfg) as Record<string, any>;
  raw.zeit.start = toHHMM(raw.zeit.start);
  raw.zeit.ende = toHHMM(raw.zeit.ende);
  for (const b of raw.blockierte_fenster) {
    b.von = toHHMM(b.von);
    b.bis = toHHMM(b.bis);
  }
  for (const g of raw.gruppen) {
    for (const p of g.spieler) {
      if (p.ab != null) p.ab = toHHMM(p.ab);
      if (p.bis != null) p.bis = toHHMM(p.bis);
    }
  }
  for (const t of raw.timeslots) {
    t.von = toHHMM(t.von);
    t.bis = toHHMM(t.bis);
  }
  return raw;
}

export interface QuickEntry {
  name: string;
  ab?: number;
  bis?: number;
  level?: number;
  geschlecht?: Geschlecht;
}

/**
 * Schnellerfassung, eine Person je Zeile:
 *   Vorname Nachname
 *   Vorname Nachname; ab=15:00; bis=16:30; level=3,5; w
 */
export function parseQuickEntry(text: string): QuickEntry[] {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((line) => {
      const parts = line.split(";").map((s) => s.trim());
      const entry: QuickEntry = { name: parts[0] ?? "" };
      for (const part of parts.slice(1)) {
        const [k, v] = part.split("=").map((s) => s.trim());
        const key = (k ?? "").toLowerCase();
        if (key === "ab" && v) entry.ab = toMin(v);
        else if (key === "bis" && v) entry.bis = toMin(v);
        else if (key === "level" && v) {
          const n = Number(v.replace(",", "."));
          if (Number.isFinite(n)) entry.level = n;
        } else if (["w", "m", "d"].includes(key) && v === undefined) entry.geschlecht = key as Geschlecht;
      }
      return entry;
    })
    .filter((e) => e.name.length > 0);
}

/** Nächste freie Spieler-id (p001, p002 …) über alle Gruppen. */
export function nextPlayerIds(config: TurnierConfig, count: number): string[] {
  let max = 0;
  for (const g of config.gruppen) {
    for (const p of g.spieler) {
      const m = /^p(\d+)$/.exec(p.id);
      if (m) max = Math.max(max, parseInt(m[1]!, 10));
    }
  }
  return Array.from({ length: count }, (_, i) => `p${String(max + i + 1).padStart(3, "0")}`);
}

export function allPlayers(config: TurnierConfig): Spieler[] {
  return config.gruppen.flatMap((g) => g.spieler);
}

export function detectDuplicateNames(players: readonly Spieler[]): { name: string; ids: string[] }[] {
  const byName = new Map<string, Spieler[]>();
  for (const p of players) {
    const key = fold(p.name);
    byName.set(key, [...(byName.get(key) ?? []), p]);
  }
  return [...byName.values()].filter((l) => l.length > 1).map((l) => ({ name: l[0]!.name, ids: l.map((p) => p.id) }));
}

const overlaps = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && b1 < a2;

export function validateConfig(config: TurnierConfig): { errors: Meldung[]; warnings: Meldung[] } {
  const errors: Meldung[] = [];
  const warnings: Meldung[] = [];
  const groupIds = config.gruppen.map((g) => g.id);
  const courtSet = new Set(config.courts);
  const tsName = (t: { id: string }, i: number) => t.id || `Zeitfenster ${i + 1}`;

  if (config.timeslots.length === 0) errors.push({ code: "no_timeslots", ref: "timeslots", message: "Lege mindestens ein Zeitfenster an." });
  if (config.gruppen.length === 0) errors.push({ code: "no_groups", ref: "gruppen", message: "Lege mindestens eine Gruppe an." });

  config.timeslots.forEach((t, i) => {
    for (const gid of t.gruppen) {
      if (!groupIds.includes(gid)) errors.push({ code: "timeslot_unknown_group", ref: t.id, message: `${tsName(t, i)} verweist auf eine unbekannte Gruppe „${gid}“.` });
    }
    if (t.gruppen.length === 0) errors.push({ code: "timeslot_no_group", ref: t.id, message: `${tsName(t, i)}: Wähle mindestens eine Gruppe.` });
    if (t.courts.length === 0) errors.push({ code: "timeslot_no_court", ref: t.id, message: `${tsName(t, i)}: Wähle mindestens einen Court.` });
    if (t.bis <= t.von) errors.push({ code: "timeslot_empty", ref: t.id, message: `${tsName(t, i)}: Das Ende liegt nicht nach dem Beginn.` });
    if (t.von < config.zeit.start || t.bis > config.zeit.ende) {
      errors.push({ code: "timeslot_outside_tournament", ref: t.id, message: `${tsName(t, i)} liegt außerhalb der Turnierzeit ${toHHMM(config.zeit.start)}–${toHHMM(config.zeit.ende)} Uhr.` });
    }
    for (const c of t.courts) {
      if (!courtSet.has(c)) errors.push({ code: "timeslot_unknown_court", ref: t.id, message: `${tsName(t, i)} nutzt Court ${c}, den es im Turnier nicht gibt.` });
    }
  });

  for (let i = 0; i < config.timeslots.length; i++) {
    for (let j = i + 1; j < config.timeslots.length; j++) {
      const a = config.timeslots[i]!;
      const b = config.timeslots[j]!;
      const shared = a.courts.filter((c) => b.courts.includes(c));
      if (shared.length > 0 && overlaps(a.von, a.bis, b.von, b.bis)) {
        errors.push({
          code: "court_overlap",
          ref: [a.id, b.id],
          message: `${tsName(a, i)} und ${tsName(b, j)} überschneiden sich auf Court ${shared.join(", ")}. Sollen sich Gruppen Courts teilen, trag sie in dasselbe Zeitfenster ein.`,
        });
      }
      const sharedGroup = a.gruppen.filter((g) => b.gruppen.includes(g));
      if (sharedGroup.length > 0 && overlaps(a.von, a.bis, b.von, b.bis)) {
        errors.push({ code: "group_in_overlapping_timeslots", ref: [a.id, b.id], message: `Gruppe ${sharedGroup.join(", ")} steht in zwei Zeitfenstern, die sich überschneiden.` });
      }
    }
  }

  const allIds = new Set<string>();
  for (const g of config.gruppen) {
    if (g.spieler.length < 4) errors.push({ code: "group_too_small", ref: g.id, message: `${g.name} hat weniger als 4 Spieler:innen.` });
    for (const p of g.spieler) {
      if (allIds.has(p.id)) errors.push({ code: "player_id_duplicate", ref: p.id, message: `Die Kennung ${p.id} kommt doppelt vor.` });
      allIds.add(p.id);
      if (p.ab != null && p.bis != null && p.bis < p.ab) errors.push({ code: "bis_before_ab", ref: p.id, message: `${p.name}: „bis“ liegt vor „ab“.` });
    }
    if (!config.timeslots.some((t) => t.gruppen.includes(g.id))) {
      warnings.push({ code: "group_without_timeslot", ref: g.id, message: `${g.name} steht in keinem Zeitfenster und spielt deshalb nicht.` });
    }
  }

  for (const g of config.gruppen) {
    const n = g.spieler.length;
    const inRotation = config.timeslots.some((t) => t.gruppen.includes(g.id) && t.zuteilung === "wechsel");
    if (n % 4 !== 0 && n >= 4) {
      warnings.push({ code: "group_size_not_div4", ref: g.id, message: `${g.name}: ${n} Personen sind nicht durch 4 teilbar, je Runde pausieren ${n % 4} zusätzlich.` });
    }
    if (inRotation) {
      for (const t of config.timeslots.filter((ts) => ts.gruppen.includes(g.id) && ts.zuteilung === "wechsel")) {
        if (n > 0 && n < 4 * t.courts.length) {
          warnings.push({ code: "rotation_courts_idle", ref: g.id, message: `${g.name}: ${n} Personen füllen im Wechsel nicht alle ${t.courts.length} Courts, ${t.courts.length - Math.floor(n / 4)} bleiben in ihren Runden frei.` });
        }
      }
    }
  }

  for (const d of detectDuplicateNames(allPlayers(config))) {
    warnings.push({ code: "name_duplicate", ref: d.ids, message: `Der Name „${d.name}“ kommt mehrfach vor. Unterscheide die Personen, z. B. mit dem Anfangsbuchstaben des Nachnamens.` });
  }

  config.timeslots.forEach((t, i) => {
    const groups = t.gruppen.map((gid) => config.gruppen.find((g) => g.id === gid)).filter((g) => g !== undefined);
    if (t.zuteilung !== "wechsel") {
      const capacity = groups.reduce((s, g) => s + Math.floor(g.spieler.length / 4), 0);
      if (groups.length > 0 && capacity < t.courts.length) {
        warnings.push({ code: "courts_never_fully_used", ref: t.id, message: `${tsName(t, i)}: Mit diesen Gruppen sind höchstens ${capacity} von ${t.courts.length} Courts gleichzeitig belegt.` });
      }
    }
    const subWindows = cutIntoSubWindows(t, config.blockierte_fenster);
    const total = subWindows.reduce((s, sw) => s + calcRounds(sw.dauer, config.zeit.matchdauer_min, config.zeit.wechselzeit_min).runden, 0);
    if (total === 0) warnings.push({ code: "zero_rounds", ref: t.id, message: `${tsName(t, i)} ist zu kurz für eine Runde.` });
  });

  for (const g of config.gruppen) {
    const rounds = groupRoundGeometry(config, g.id);
    for (const p of g.spieler) {
      if (p.ab == null && p.bis == null) continue;
      if (rounds.length > 0 && !rounds.some((r) => isAvailable(p, r.start, r.ende))) {
        warnings.push({ code: "player_never_available", ref: p.id, message: `${p.name} ist in keiner Runde verfügbar (ab/bis prüfen).` });
      }
    }
  }

  return { errors, warnings };
}
