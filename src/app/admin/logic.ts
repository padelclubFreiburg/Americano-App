/**
 * Reine Admin-Logik (ohne React, getestet in test/admin-logic.test.ts):
 * Anmeldungen importieren, mit dem Event abgleichen, Ausfälle eintragen, planen und neu planen.
 */
import {
  GROUP_LETTERS,
  defaultReplanFrom,
  deepClone,
  generatePlan,
  getGroupStatus,
  hasPlan,
  mapGender,
  nextPlayerIds,
  playerNames,
  replan,
  resultFor,
  suggestGroups,
  type Ergebnisse,
  type Gruppe,
  type Plan,
  type Spieler,
  type TurnierConfig,
} from "../../engine";
import type { Participant, RegistrationStatus } from "../../shared/events";
import type { Runtime } from "../../shared/api";

const fmtLv = (l: number | null | undefined) => (l == null ? "–" : l.toLocaleString("de-DE", { maximumFractionDigits: 2 }));

export const STATUS_TEXT: Record<RegistrationStatus, string> = {
  registered: "im Lostopf",
  confirmed: "dabei",
  waitlist: "Warteliste",
  cancelled: "abgemeldet",
  excluded: "ausgeschlossen",
};

export function participantName(p: Pick<Participant, "firstName" | "lastName">): string {
  return `${p.firstName.trim()} ${p.lastName.trim()}`.trim();
}

function toSpieler(p: Participant, id: string): Spieler {
  return { id, name: participantName(p), level: p.level, geschlecht: mapGender(p.gender), registrationId: p.registrationId };
}

export function ensureGroups(config: TurnierConfig, count: number): TurnierConfig {
  const c = deepClone(config);
  while (c.gruppen.length < count) {
    const id = GROUP_LETTERS[c.gruppen.length]!;
    c.gruppen.push({ id, name: `Gruppe ${id}`, spieler: [] });
  }
  return c;
}

/**
 * Erstimport: ausgewählte Personen nach Level auf die Gruppen verteilen. Vorhandene Personen
 * ohne Anmeldung (von Hand eingetragen) bleiben in ihren Gruppen und zählen mit.
 */
export function importParticipants(config: TurnierConfig, people: Participant[], groupCount: number): TurnierConfig {
  let c = ensureGroups(config, Math.max(1, groupCount));
  c.gruppen = c.gruppen.slice(0, Math.max(groupCount, 1));
  const manual = c.gruppen.flatMap((g) => g.spieler.filter((p) => !p.registrationId));
  const known = new Set(c.gruppen.flatMap((g) => g.spieler.map((p) => p.registrationId).filter(Boolean)));
  const fresh = people.filter((p) => !known.has(p.registrationId));
  const ids = nextPlayerIds(c, fresh.length);
  const imported = [...c.gruppen.flatMap((g) => g.spieler.filter((p) => p.registrationId)), ...fresh.map((p, i) => toSpieler(p, ids[i]!))];
  const all = [...imported, ...manual];
  const groups = suggestGroups(
    all.map((s) => ({ key: s.id, name: s.name, level: s.level ?? null, geschlecht: s.geschlecht ?? null, s })),
    c.gruppen.length,
  );
  c.gruppen = c.gruppen.map((g, i) => ({ ...g, spieler: groups[i]!.map((x) => x.s) }));
  return c;
}

/** Gruppen nach Level neu vorschlagen (alle Personen, auch von Hand eingetragene) */
export function resuggestGroups(config: TurnierConfig): TurnierConfig {
  const c = deepClone(config);
  const all = c.gruppen.flatMap((g) => g.spieler);
  const groups = suggestGroups(
    all.map((s) => ({ key: s.id, name: s.name, level: s.level ?? null, geschlecht: s.geschlecht ?? null, s })),
    c.gruppen.length,
  );
  c.gruppen = c.gruppen.map((g, i) => ({ ...g, spieler: groups[i]!.map((x) => x.s) }));
  return c;
}

export interface SyncDiff {
  /** bestätigt im Event, aber nicht im Turnier */
  added: Participant[];
  /** im Turnier, aber im Event nicht mehr bestätigt (oder gar nicht mehr vorhanden) */
  removed: { player: Spieler; gruppeId: string; status: RegistrationStatus | "fehlt" }[];
  /** Name, Level oder Geschlecht geändert */
  changed: { player: Spieler; gruppeId: string; participant: Participant; changes: string[] }[];
}

/** Abgleich mit den aktuellen Anmeldungen. Ausfälle (bis gesetzt) zählen nicht als „im Turnier“. */
export function diffWithEvent(config: TurnierConfig, participants: Participant[]): SyncDiff {
  const byReg = new Map(participants.map((p) => [p.registrationId, p]));
  const inTournament = new Map<string, { player: Spieler; gruppeId: string }>();
  for (const g of config.gruppen) for (const p of g.spieler) if (p.registrationId) inTournament.set(p.registrationId, { player: p, gruppeId: g.id });

  const added = participants.filter((p) => p.status === "confirmed" && !inTournament.has(p.registrationId)).sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999));
  const removed: SyncDiff["removed"] = [];
  const changed: SyncDiff["changed"] = [];
  for (const [regId, { player, gruppeId }] of inTournament) {
    const p = byReg.get(regId);
    if (!p || p.status !== "confirmed") {
      if (player.bis == null) removed.push({ player, gruppeId, status: p ? p.status : "fehlt" });
      continue;
    }
    const changes: string[] = [];
    if (participantName(p) !== player.name) changes.push(`Name: ${player.name} → ${participantName(p)}`);
    if ((p.level ?? null) !== (player.level ?? null)) changes.push(`Level: ${fmtLv(player.level)} → ${fmtLv(p.level)}`);
    const g = mapGender(p.gender);
    if (g !== (player.geschlecht ?? null)) changes.push("Geschlecht geändert");
    if (changes.length) changed.push({ player, gruppeId, participant: p, changes });
  }
  return { added, removed, changed };
}

/** Gruppe mit dem nächsten Durchschnittslevel (für Nachrücker:innen) */
export function closestGroup(config: TurnierConfig, level: number | null): string {
  const groups = config.gruppen;
  if (groups.length === 0) return "A";
  if (level == null) return groups.slice().sort((a, b) => a.spieler.length - b.spieler.length)[0]!.id;
  let best = groups[0]!;
  let bestDiff = Infinity;
  for (const g of groups) {
    const lv = g.spieler.filter((p) => p.bis == null).map((p) => p.level).filter((l): l is number => l != null);
    const avg = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : 0;
    const diff = Math.abs(avg - level);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = g;
    }
  }
  return best.id;
}

export interface SyncSelection {
  add: { participant: Participant; gruppeId: string }[];
  remove: string[]; // player ids
  update: string[]; // player ids
}

/**
 * Abgleich anwenden. Hat das Turnier schon Ergebnisse (started), werden Personen nicht gelöscht,
 * sondern fallen ab dropFrom aus (bis = Startzeit), Neue kommen ab dieser Zeit dazu (ab).
 */
export function applySync(config: TurnierConfig, participants: Participant[], sel: SyncSelection, opts: { started: boolean; dropFrom: number | null }): TurnierConfig {
  const c = deepClone(config);
  const byReg = new Map(participants.map((p) => [p.registrationId, p]));
  for (const g of c.gruppen) {
    g.spieler = g.spieler
      .map((p) => {
        if (sel.update.includes(p.id) && p.registrationId && byReg.has(p.registrationId)) {
          const src = byReg.get(p.registrationId)!;
          return { ...p, name: participantName(src), level: src.level, geschlecht: mapGender(src.gender) };
        }
        return p;
      })
      .flatMap((p) => {
        if (!sel.remove.includes(p.id)) return [p];
        if (opts.started) return [{ ...p, bis: opts.dropFrom ?? p.bis ?? null }];
        return [];
      });
  }
  const ids = nextPlayerIds(c, sel.add.length);
  sel.add.forEach(({ participant, gruppeId }, i) => {
    const g = c.gruppen.find((x) => x.id === gruppeId) ?? c.gruppen[0];
    if (!g) return;
    const s = toSpieler(participant, ids[i]!);
    if (opts.started && opts.dropFrom != null) s.ab = opts.dropFrom;
    g.spieler.push(s);
  });
  return c;
}

export function hasAnyResult(plan: Plan, results: Ergebnisse): boolean {
  return Object.keys(plan.groups).some((g) => getGroupStatus(plan, results, g).lastRoundWithResult > 0);
}

/** Frühester Start einer Runde, die neu geplant würde (für „fällt aus ab …“) */
export function nextReplanStart(config: TurnierConfig, plan: Plan, results: Ergebnisse, nowMin: number | null): number | null {
  let earliest: number | null = null;
  for (const g of config.gruppen) {
    const from = defaultReplanFrom(plan, results, g.id, nowMin);
    const r = plan.groups[g.id]?.rounds.find((x) => x.rundenNr === from);
    if (r && (earliest == null || r.start < earliest)) earliest = r.start;
  }
  return earliest;
}

export interface PlanOutcome {
  plan: Plan;
  runtime: Runtime;
  changedRounds: number;
  lines: string[];
  fresh: boolean;
}

/**
 * Plan erstellen oder neu planen. Ohne Ergebnisse wird komplett neu erstellt, sonst bleiben
 * gespielte (und mit nowMin auch laufende) Runden stehen und nur der Rest wird neu gepaart.
 */
export function planOrReplan(config: TurnierConfig, plan: Plan, results: Ergebnisse, runtime: Runtime, actor: string, reason: string, nowMin: number | null): PlanOutcome {
  const rt: Runtime = deepClone(runtime);
  rt.planVersion = (rt.planVersion ?? 0) + 1;
  rt.planStale = false;
  if (!hasPlan(plan) || !hasAnyResult(plan, results)) {
    rt.changeFlags = {};
    rt.replanHistory = [...(rt.replanHistory ?? []), { at: new Date().toISOString(), by: actor, planVersion: rt.planVersion, changedRounds: 0, reason }];
    return { plan: generatePlan(config), runtime: rt, changedRounds: 0, lines: [], fresh: true };
  }
  const from: Record<string, number> = {};
  for (const g of config.gruppen) from[g.id] = plan.groups[g.id] ? defaultReplanFrom(plan, results, g.id, nowMin) : 1;
  const names = playerNames(config);
  const res = replan(config, plan, from, names);
  const lines: string[] = [];
  let changedRounds = 0;
  const flags: Record<string, number> = {};
  for (const [gid, diff] of Object.entries(res.diffs)) {
    const gname = config.gruppen.find((g) => g.id === gid)?.name ?? gid;
    for (const rd of diff.roundDiffs) {
      changedRounds++;
      if (rd.changeType === "added") lines.push(`${gname}, Runde ${rd.rundenNr}: neu`);
      else if (rd.changeType === "removed") lines.push(`${gname}, Runde ${rd.rundenNr}: entfällt`);
      for (const cd of rd.courtDiffs ?? []) {
        lines.push(`${gname}, Runde ${rd.rundenNr}, Court ${cd.court}: ${cd.changeDescription}`);
        if (cd.after) flags[cd.after.match_id] = rt.planVersion;
      }
    }
  }
  rt.changeFlags = flags;
  rt.replanHistory = [...(rt.replanHistory ?? []), { at: new Date().toISOString(), by: actor, planVersion: rt.planVersion, changedRounds, reason }];
  return { plan: res.plan, runtime: rt, changedRounds, lines, fresh: false };
}

export function findPlayer(config: TurnierConfig, id: string): { player: Spieler; group: Gruppe } | null {
  for (const g of config.gruppen) {
    const p = g.spieler.find((x) => x.id === id);
    if (p) return { player: p, group: g };
  }
  return null;
}

/** Hat die Person schon ein Match mit Ergebnis? Dann nicht löschen, nur „fällt aus“. */
export function hasPlayed(plan: Plan, results: Ergebnisse, playerId: string): boolean {
  for (const g of Object.values(plan.groups))
    for (const r of g.rounds)
      for (const m of r.matches) if (resultFor(results, m) && [...m.team1, ...m.team2].includes(playerId)) return true;
  return false;
}

export function updatePlayer(config: TurnierConfig, id: string, patch: Partial<Spieler>, moveTo?: string): TurnierConfig {
  const c = deepClone(config);
  let found: Spieler | null = null;
  for (const g of c.gruppen) {
    const i = g.spieler.findIndex((p) => p.id === id);
    if (i >= 0) {
      found = { ...g.spieler[i]!, ...patch };
      if (moveTo && moveTo !== g.id) g.spieler.splice(i, 1);
      else g.spieler[i] = found;
    }
  }
  if (found && moveTo) {
    const target = c.gruppen.find((g) => g.id === moveTo);
    if (target && !target.spieler.some((p) => p.id === id)) target.spieler.push(found);
  }
  return c;
}

export function removePlayer(config: TurnierConfig, id: string): TurnierConfig {
  const c = deepClone(config);
  for (const g of c.gruppen) g.spieler = g.spieler.filter((p) => p.id !== id);
  return c;
}

export function addPlayers(config: TurnierConfig, gruppeId: string, people: Omit<Spieler, "id">[]): TurnierConfig {
  const c = deepClone(config);
  const g = c.gruppen.find((x) => x.id === gruppeId);
  if (!g) return c;
  const ids = nextPlayerIds(c, people.length);
  people.forEach((p, i) => g.spieler.push({ ...p, id: ids[i]! }));
  return c;
}
