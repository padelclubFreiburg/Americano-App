/** Anzeige-Helfer: Zeiten, Daten, Namen. */
import { toHHMM, type Match, type TurnierConfig } from "../engine";

export const hhmm = toHHMM;

export function timeRange(start: number, ende: number): string {
  return `${toHHMM(start)}–${toHHMM(ende)}`;
}

/** „2026-12-19“ → „Sa, 19.12.2026“ */
export function formatDate(iso: string, withWeekday = true): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("de-DE", { weekday: withWeekday ? "short" : undefined, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function namesOf(config: TurnierConfig): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of config.gruppen) for (const p of g.spieler) out[p.id] = p.name;
  return out;
}

export function teamLabel(names: Record<string, string>, team: readonly string[]): string {
  return team.map((p) => names[p] ?? p).join(" & ");
}

export function groupName(config: TurnierConfig, id: string): string {
  return config.gruppen.find((g) => g.id === id)?.name ?? `Gruppe ${id}`;
}

export function matchLabel(config: TurnierConfig, m: Match): string {
  return `${groupName(config, m.gruppeId)}, Runde ${m.rundenNr}, Court ${m.court}`;
}

/** Minuten seit Mitternacht, wenn heute der Turniertag ist, sonst null */
export function nowMinutesOn(datum: string, now = new Date()): number | null {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return today === datum ? now.getHours() * 60 + now.getMinutes() : null;
}

export const STATUS_LABEL: Record<string, string> = { entwurf: "Entwurf", geplant: "Geplant", laufend: "Läuft", abgeschlossen: "Abgeschlossen" };

export const GESCHLECHT_LABEL: Record<string, string> = { w: "weiblich", m: "männlich", d: "divers" };

/** Playtomic-Level mit Dezimalkomma, z. B. „3,25“ */
export function fmtLevel(level: number | null | undefined, digits = 2): string {
  if (level == null) return "–";
  return level.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: digits });
}
