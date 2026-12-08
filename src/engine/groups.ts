/**
 * Gruppenvorschlag nach Level: sortiert nach Playtomic-Level (absteigend) und schneidet in
 * gleich große Blöcke. Personen ohne Level kommen ans Ende und werden markiert. Die
 * Geschlechterverteilung wird je Gruppe angezeigt, die Einteilung passt der Admin von Hand an.
 */
import type { Geschlecht } from "./types";

export interface Kandidat {
  key: string;
  name: string;
  level: number | null;
  geschlecht: Geschlecht | null;
}

export function suggestGroups<T extends Kandidat>(people: readonly T[], groupCount: number): T[][] {
  const n = Math.max(1, Math.floor(groupCount));
  const sorted = people.slice().sort((a, b) => {
    if (a.level == null && b.level == null) return a.name.localeCompare(b.name, "de");
    if (a.level == null) return 1;
    if (b.level == null) return -1;
    return b.level - a.level || a.name.localeCompare(b.name, "de");
  });
  const groups: T[][] = Array.from({ length: n }, () => []);
  const base = Math.floor(sorted.length / n);
  let extra = sorted.length % n;
  let idx = 0;
  for (let g = 0; g < n; g++) {
    const size = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra--;
    groups[g] = sorted.slice(idx, idx + size);
    idx += size;
  }
  return groups;
}

export function genderCounts(people: readonly { geschlecht?: Geschlecht | null }[]) {
  const c = { w: 0, m: 0, d: 0, unbekannt: 0 };
  for (const p of people) {
    if (p.geschlecht === "w" || p.geschlecht === "m" || p.geschlecht === "d") c[p.geschlecht]++;
    else c.unbekannt++;
  }
  return c;
}

export function levelSpan(people: readonly { level?: number | null }[]) {
  const lv = people.map((p) => p.level).filter((l): l is number => l != null);
  if (lv.length === 0) return null;
  return { min: Math.min(...lv), max: Math.max(...lv), avg: lv.reduce((a, b) => a + b, 0) / lv.length };
}

/** Geschlecht aus der Anmeldung („Weiblich“, „Männlich“, „Divers“) */
export function mapGender(value: string | null | undefined): Geschlecht | null {
  const v = (value ?? "").trim().toLowerCase();
  if (v.startsWith("w")) return "w";
  if (v.startsWith("m")) return "m";
  if (v.startsWith("d")) return "d";
  return null;
}
