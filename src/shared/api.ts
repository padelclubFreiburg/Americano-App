/** Datenformate zwischen Worker und App. */
import type { Ergebnis, Ergebnisse, Plan, RankingMode, TurnierConfig, TurnierStatus } from "../engine";

export interface Runtime {
  /** zählt jede Planung und Neuplanung */
  planVersion: number;
  /** match_id → Planversion, in der sich das Match bei einer Neuplanung geändert hat */
  changeFlags: Record<string, number>;
  rankingModePinned: Record<string, RankingMode | null>;
  replanHistory: { at: string; by: string; planVersion: number; changedRounds: number; reason: string }[];
  /** Konfiguration wurde nach dem letzten Planen geändert: „Neu planen“ nötig */
  planStale?: boolean;
}

export interface TournamentSummary {
  id: string;
  name: string;
  datum: string;
  status: TurnierStatus;
  eventId: string | null;
  updatedAt: string;
  updatedBy: string;
}

export interface TournamentDoc extends TournamentSummary {
  config: TurnierConfig;
  plan: Plan;
  runtime: Runtime;
  results: Ergebnisse;
  version: number;
  revision: number;
  entry: { enabled: boolean; token: string; pin: string | null } | null;
  live: { enabled: boolean; token: string } | null;
}

/** Was Eingabe-Geräte und die Live-Ansicht sehen: nur Namen, kein Level, kein Geschlecht. */
export interface SharedDoc {
  id: string;
  name: string;
  datum: string;
  status: TurnierStatus;
  config: TurnierConfig;
  plan: Plan;
  runtime: Pick<Runtime, "rankingModePinned">;
  results: Ergebnisse;
  revision: number;
}

export interface ResultConflict {
  ok: false;
  conflict: "version" | "players";
  message: string;
  current: Ergebnis | null;
}

export interface HistoryEntry {
  matchId: string;
  team1: number | null;
  team2: number | null;
  version: number;
  actor: string;
  createdAt: string;
}

export interface ResultInput {
  team1: number | null;
  team2: number | null;
  players: string[];
  baseVersion: number;
  force?: boolean;
}
