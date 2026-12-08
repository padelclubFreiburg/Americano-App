/** Rundengeometrie (§5): Zeitfenster in Runden schneiden, gesperrte Zeiten aussparen. */
import type { BlockiertesFenster, Spieler, Timeslot, TurnierConfig } from "./types";

export interface SubWindow {
  id: string;
  timeslotId: string;
  gruppen: string[];
  courts: number[];
  von: number;
  bis: number;
  dauer: number;
}

export interface RoundGeom {
  subWindowId: string;
  start: number;
  ende: number;
}

export function cutIntoSubWindows(timeslot: Timeslot, blocked: readonly BlockiertesFenster[]): SubWindow[] {
  const relevant = blocked.filter((bw) => bw.bis > timeslot.von && bw.von < timeslot.bis).slice().sort((a, b) => a.von - b.von);
  const merged: { von: number; bis: number }[] = [];
  for (const bw of relevant) {
    const last = merged[merged.length - 1];
    if (last && bw.von <= last.bis) last.bis = Math.max(last.bis, bw.bis);
    else merged.push({ von: bw.von, bis: bw.bis });
  }
  const raw: { von: number; bis: number }[] = [];
  let cursor = timeslot.von;
  for (const block of merged) {
    const bStart = Math.max(block.von, timeslot.von);
    const bEnd = Math.min(block.bis, timeslot.bis);
    if (bStart > cursor) raw.push({ von: cursor, bis: bStart });
    cursor = Math.max(cursor, bEnd);
  }
  if (cursor < timeslot.bis) raw.push({ von: cursor, bis: timeslot.bis });
  return raw
    .filter((sw) => sw.bis > sw.von)
    .map((sw, i) => ({
      id: `${timeslot.id || "ts"}_sw${i + 1}`,
      timeslotId: timeslot.id,
      gruppen: timeslot.gruppen,
      courts: timeslot.courts,
      von: sw.von,
      bis: sw.bis,
      dauer: sw.bis - sw.von,
    }));
}

export function calcRounds(dauer: number, matchdauer: number, wechselzeit: number) {
  const runden = Math.max(0, Math.floor((dauer + wechselzeit) / (matchdauer + wechselzeit)));
  const restzeit = dauer - (runden * matchdauer + Math.max(runden - 1, 0) * wechselzeit);
  const rounds: { index: number; start: number; ende: number }[] = [];
  for (let r = 1; r <= runden; r++) {
    const start = (r - 1) * (matchdauer + wechselzeit);
    rounds.push({ index: r, start, ende: start + matchdauer });
  }
  return { runden, restzeit, rounds };
}

export function isAvailable(p: Pick<Spieler, "ab" | "bis">, roundStart: number, roundEnde: number): boolean {
  return (p.ab == null || p.ab <= roundStart) && (p.bis == null || roundEnde <= p.bis);
}

export function calcActive(verfuegbarCount: number, courtsCount: number) {
  const courtsNutzbar = Math.min(courtsCount, Math.floor(verfuegbarCount / 4));
  const aktive = 4 * courtsNutzbar;
  return { courtsNutzbar, aktive, freilosCount: verfuegbarCount - aktive };
}

function clip(subWindows: SubWindow[], notBefore: number | null | undefined): SubWindow[] {
  if (notBefore == null) return subWindows;
  return subWindows
    .map((sw) => {
      if (sw.bis <= notBefore) return null;
      if (sw.von < notBefore) return { ...sw, von: notBefore, dauer: sw.bis - notBefore };
      return sw;
    })
    .filter((sw): sw is SubWindow => sw !== null);
}

/** Runden eines Timeslots in zeitlicher Reihenfolge, optional erst ab notBefore (Neuplanung). */
export function timeslotRoundGeometry(config: TurnierConfig, timeslot: Timeslot, notBefore?: number | null): RoundGeom[] {
  const subWindows = clip(cutIntoSubWindows(timeslot, config.blockierte_fenster), notBefore);
  const rounds: RoundGeom[] = [];
  for (const sw of subWindows) {
    const calc = calcRounds(sw.dauer, config.zeit.matchdauer_min, config.zeit.wechselzeit_min);
    for (const r of calc.rounds) rounds.push({ subWindowId: sw.id, start: sw.von + r.start, ende: sw.von + r.ende });
  }
  return rounds;
}

/** Alle Runden, die eine Gruppe über ihre Timeslots haben kann (für Prüfungen). */
export function groupRoundGeometry(config: TurnierConfig, gruppeId: string): RoundGeom[] {
  return config.timeslots
    .filter((t) => t.gruppen.includes(gruppeId))
    .flatMap((t) => timeslotRoundGeometry(config, t))
    .sort((a, b) => a.start - b.start);
}
