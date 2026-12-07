/**
 * Datenmodell der Turnier-Engine. Zeiten intern als Minuten seit Mitternacht (600 = 10:00).
 * Die Engine ist rein (kein I/O) und läuft im Browser und im Worker gleich.
 */

export type Geschlecht = "w" | "m" | "d";

export interface Spieler {
  id: string;
  name: string;
  /** frühestens ab (Minuten), sonst ab Turnierbeginn */
  ab?: number | null;
  /** spätestens bis (Minuten), sonst bis Turnierende */
  bis?: number | null;
  /** Playtomic-Level 0–7 */
  level?: number | null;
  geschlecht?: Geschlecht | null;
  /** Verbindung zur Anmeldung im Events-Worker (registration.id) */
  registrationId?: string | null;
}

export interface Gruppe {
  id: string;
  name: string;
  spieler: Spieler[];
}

export interface BlockiertesFenster {
  von: number;
  bis: number;
  bezeichnung?: string;
}

/**
 * ausgleich: Gruppen teilen sich die Courts, die Engine verteilt sie Runde für Runde fair
 *            nach der bisherigen Spielquote jeder Person (bisheriges Verhalten).
 * wechsel:   Die Gruppen spielen reihum, je Runde eine ganze Gruppe auf allen Courts
 *            (Winter-Americano: A, B, C, A, B, C …).
 */
export type Zuteilung = "ausgleich" | "wechsel";

export interface Timeslot {
  id: string;
  von: number;
  bis: number;
  gruppen: string[];
  courts: number[];
  zuteilung?: Zuteilung;
}

export interface TurnierConfig {
  meta: { name: string; datum: string; seed: number };
  zeit: { start: number; ende: number; matchdauer_min: number; wechselzeit_min: number };
  courts: number[];
  blockierte_fenster: BlockiertesFenster[];
  scoring: { max_punkte_plausibilitaet: number; mindest_runden_wertung: number };
  paarung: {
    /** Teams eines Matches nach Playtomic-Level ausgleichen (nur wenn alle vier ein Level haben) */
    levelAusgleich: boolean;
  };
  gruppen: Gruppe[];
  timeslots: Timeslot[];
}

export interface Match {
  match_id: string;
  gruppeId: string;
  rundenNr: number;
  court: number;
  team1: [string, string];
  team2: [string, string];
  start: number;
  ende: number;
}

export interface Runde {
  id: string;
  gruppeId: string;
  rundenNr: number;
  subWindowId: string;
  start: number;
  ende: number;
  verfuegbar: string[];
  courtsNutzbar: number;
  aktive: number;
  freilos: string[];
  matches: Match[];
  meta: { iterations: number; timeLimitHit: boolean; unavoidableRepeatNote: boolean };
}

export interface Plan {
  groups: Record<string, { rounds: Runde[] }>;
}

/** Ein eingetragenes Ergebnis. players hält die Besetzung fest, für die es eingetragen wurde. */
export interface Ergebnis {
  team1: number;
  team2: number;
  /** team1[0], team1[1], team2[0], team2[1] zum Zeitpunkt der Eingabe */
  players: string[];
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export type Ergebnisse = Record<string, Ergebnis>;

export interface Meldung {
  code: string;
  ref: string | string[] | number;
  message: string;
}
