/** Vorlagen für häufige Formate. Sie setzen Gruppen und Zeitfenster, die Personen bleiben erhalten. */
import type { Gruppe, TurnierConfig, Zuteilung } from "./types";
import { deepClone } from "./util";

export const GROUP_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export interface FormatVorlage {
  gruppen: number;
  courts: number;
  start: number;
  ende: number;
  matchdauer: number;
  wechselzeit: number;
  zuteilung: Zuteilung;
}

/** Winter-Americano: 3 Gruppen im Wechsel auf 3 Courts, 10–13 Uhr, 12 Minuten → 15 Runden */
export const WINTER_VORLAGE: FormatVorlage = { gruppen: 3, courts: 3, start: 600, ende: 780, matchdauer: 12, wechselzeit: 0, zuteilung: "wechsel" };

/** Klassisches Americano: eine Gruppe, Pausen nach Bedarf */
export const KLASSISCH_VORLAGE: FormatVorlage = { gruppen: 1, courts: 3, start: 600, ende: 780, matchdauer: 12, wechselzeit: 3, zuteilung: "ausgleich" };

export function applyFormat(config: TurnierConfig, v: FormatVorlage): TurnierConfig {
  const c = deepClone(config);
  const people = c.gruppen.flatMap((g) => g.spieler);
  const gruppen: Gruppe[] = Array.from({ length: v.gruppen }, (_, i) => {
    const id = GROUP_LETTERS[i]!;
    return { id, name: `Gruppe ${id}`, spieler: [] };
  });
  // vorhandene Personen in der bisherigen Reihenfolge verteilen
  const per = Math.ceil(people.length / Math.max(1, v.gruppen));
  people.forEach((p, i) => gruppen[Math.min(v.gruppen - 1, Math.floor(i / per))]!.spieler.push(p));
  c.gruppen = gruppen;
  c.courts = Array.from({ length: v.courts }, (_, i) => i + 1);
  c.zeit = { start: v.start, ende: v.ende, matchdauer_min: v.matchdauer, wechselzeit_min: v.wechselzeit };
  c.blockierte_fenster = [];
  c.timeslots = [{ id: "ts1", von: v.start, bis: v.ende, gruppen: gruppen.map((g) => g.id), courts: c.courts.slice(), zuteilung: v.zuteilung }];
  return c;
}
