/** Sichten auf den Plan: Zeitleiste über alle Gruppen, Spielplan einer Person, Suche. */
import { playersOfMatch, resultFor } from "./plan";
import type { Ergebnisse, Match, Plan, Runde, TurnierConfig } from "./types";
import { fold, levenshtein } from "./util";

export interface Slot {
  /** laufende Nummer über alle Gruppen (1, 2, 3 …), nach Startzeit */
  nr: number;
  start: number;
  ende: number;
  rounds: Runde[];
  matches: Match[];
  /** Gruppen, die in diesem Slot pausieren (Wechsel) bzw. Personen mit Pause */
  freilos: string[];
}

/** Alle Runden aller Gruppen nach Startzeit zu Slots zusammengefasst. */
export function timeline(plan: Plan): Slot[] {
  const byStart = new Map<number, Runde[]>();
  for (const g of Object.values(plan.groups)) for (const r of g.rounds) byStart.set(r.start, [...(byStart.get(r.start) ?? []), r]);
  return [...byStart.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, rounds], i) => ({
      nr: i + 1,
      start,
      ende: Math.max(...rounds.map((r) => r.ende)),
      rounds: rounds.sort((a, b) => a.gruppeId.localeCompare(b.gruppeId)),
      matches: rounds.flatMap((r) => r.matches).sort((a, b) => a.court - b.court),
      freilos: rounds.flatMap((r) => r.freilos),
    }));
}

export type EintragStatus = "gespielt" | "offen" | "kuenftig" | "pause";

export interface PlayerScheduleEntry {
  slotNr: number;
  gruppeId: string;
  rundenNr: number;
  start: number;
  ende: number;
  status: EintragStatus;
  court?: number;
  partner?: string;
  gegner?: string[];
  ergebnis?: { eigene: number; gegner: number } | null;
  matchId?: string;
}

/**
 * Spielplan einer Person. „offen“ = Runde ist vorbei (spätere Runde hat Ergebnisse oder
 * Uhrzeit überschritten), aber das Ergebnis fehlt; „kuenftig“ = noch nicht gespielt.
 */
export function playerSchedule(plan: Plan, results: Ergebnisse, playerId: string): PlayerScheduleEntry[] {
  const slots = timeline(plan);
  const slotNr = new Map(slots.map((s) => [s.start, s.nr]));
  const out: PlayerScheduleEntry[] = [];
  for (const g of Object.values(plan.groups)) {
    for (const r of g.rounds) {
      if (!r.verfuegbar.includes(playerId)) continue;
      const base = { slotNr: slotNr.get(r.start) ?? 0, gruppeId: r.gruppeId, rundenNr: r.rundenNr, start: r.start, ende: r.ende };
      const m = r.matches.find((x) => playersOfMatch(x).includes(playerId));
      if (!m) {
        out.push({ ...base, status: "pause" });
        continue;
      }
      const t1 = m.team1.includes(playerId);
      const res = resultFor(results, m);
      out.push({
        ...base,
        status: res ? "gespielt" : "kuenftig",
        court: m.court,
        partner: (t1 ? m.team1 : m.team2).find((p) => p !== playerId),
        gegner: t1 ? [...m.team2] : [...m.team1],
        ergebnis: res ? { eigene: t1 ? res.team1 : res.team2, gegner: t1 ? res.team2 : res.team1 } : null,
        matchId: m.match_id,
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Suche nach Namen: Teilwort oder ein Tippfehler pro Wort. */
export function searchPlayers(config: TurnierConfig, query: string) {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const hits: { id: string; name: string; gruppeId: string; score: number }[] = [];
  for (const g of config.gruppen) {
    for (const p of g.spieler) {
      const name = fold(p.name);
      const parts = name.split(/\s+/);
      let score = 0;
      let ok = true;
      for (const w of words) {
        if (name.includes(w)) score += parts.some((x) => x.startsWith(w)) ? 3 : 2;
        else if (w.length >= 3 && parts.some((x) => levenshtein(x.slice(0, Math.max(w.length, x.length)), w) <= 1)) score += 1;
        else ok = false;
      }
      if (ok) hits.push({ id: p.id, name: p.name, gruppeId: g.id, score });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "de"));
}
