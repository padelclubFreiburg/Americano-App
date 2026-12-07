/**
 * Datenzugriff auf D1: Turniere, Ergebnisse (mit Verlauf und Konfliktprüfung), Eingabe-Sitzungen.
 */
import { completeConfig, defaultConfig, getStatus, playersOfMatch, type Ergebnis, type Ergebnisse, type Match, type Plan, type TurnierConfig } from "../engine";
import type { Ctx } from "./env";
import { newId, randomPin, randomToken, safeEqual, sha256 } from "./lib/crypto";
import { AppError } from "./lib/errors";
import type { HistoryEntry, ResultConflict, Runtime, TournamentDoc, TournamentSummary } from "../shared/api";

interface TournamentRow {
  id: string;
  name: string;
  datum: string;
  event_id: string | null;
  status: string;
  config: string;
  plan: string;
  runtime: string;
  version: number;
  revision: number;
  entry_token: string;
  entry_pin: string | null;
  entry_enabled: number;
  pin_failures: number;
  pin_locked_until: string | null;
  public_token: string;
  public_enabled: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

interface ResultRow {
  match_id: string;
  team1: number;
  team2: number;
  players: string;
  version: number;
  updated_at: string;
  updated_by: string;
}

const iso = (d: Date) => d.toISOString();

export async function getRow(ctx: Ctx, id: string): Promise<TournamentRow> {
  const row = await ctx.env.DB.prepare("SELECT * FROM tournament WHERE id = ?").bind(id).first<TournamentRow>();
  if (!row) throw new AppError(404, "Dieses Turnier gibt es nicht (mehr).");
  return row;
}

export async function rowByEntryToken(ctx: Ctx, token: string): Promise<TournamentRow> {
  const row = await ctx.env.DB.prepare("SELECT * FROM tournament WHERE entry_token = ?").bind(token).first<TournamentRow>();
  if (!row || !row.entry_enabled) throw new AppError(404, "Dieser Eingabe-Link gilt nicht (mehr). Frag die Turnierleitung nach dem aktuellen Link.");
  return row;
}

export async function rowByPublicToken(ctx: Ctx, token: string): Promise<TournamentRow> {
  const row = await ctx.env.DB.prepare("SELECT * FROM tournament WHERE public_token = ?").bind(token).first<TournamentRow>();
  if (!row || !row.public_enabled) throw new AppError(404, "Diese Live-Ansicht ist gerade nicht freigeschaltet.");
  return row;
}

export async function loadResults(ctx: Ctx, tournamentId: string): Promise<Ergebnisse> {
  const { results } = await ctx.env.DB.prepare("SELECT match_id, team1, team2, players, version, updated_at, updated_by FROM result WHERE tournament_id = ?")
    .bind(tournamentId)
    .all<ResultRow>();
  const out: Ergebnisse = {};
  for (const r of results) out[r.match_id] = { team1: r.team1, team2: r.team2, players: JSON.parse(r.players) as string[], version: r.version, updatedAt: r.updated_at, updatedBy: r.updated_by };
  return out;
}

function parseRuntime(raw: string): Runtime {
  const r = JSON.parse(raw || "{}") as Partial<Runtime>;
  return { planVersion: r.planVersion ?? 0, changeFlags: r.changeFlags ?? {}, rankingModePinned: r.rankingModePinned ?? {}, replanHistory: r.replanHistory ?? [], planStale: r.planStale ?? false };
}

export function toSummary(row: TournamentRow): TournamentSummary {
  return { id: row.id, name: row.name, datum: row.datum, status: row.status as TournamentSummary["status"], eventId: row.event_id, updatedAt: row.updated_at, updatedBy: row.updated_by };
}

export async function toDoc(ctx: Ctx, row: TournamentRow, withSecrets: boolean): Promise<TournamentDoc> {
  return {
    ...toSummary(row),
    config: completeConfig(JSON.parse(row.config) as TurnierConfig),
    plan: JSON.parse(row.plan) as Plan,
    runtime: parseRuntime(row.runtime),
    results: await loadResults(ctx, row.id),
    version: row.version,
    revision: row.revision,
    entry: withSecrets ? { enabled: !!row.entry_enabled, token: row.entry_token, pin: row.entry_pin } : null,
    live: withSecrets ? { enabled: !!row.public_enabled, token: row.public_token } : null,
  };
}

export async function listTournaments(ctx: Ctx): Promise<TournamentSummary[]> {
  const { results } = await ctx.env.DB.prepare("SELECT * FROM tournament ORDER BY datum DESC, updated_at DESC").all<TournamentRow>();
  return results.map(toSummary);
}

export async function audit(ctx: Ctx, tournamentId: string, action: string, actor: string, details?: unknown): Promise<void> {
  await ctx.env.DB.prepare("INSERT INTO audit_log (tournament_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(tournamentId, action, actor, details === undefined ? null : JSON.stringify(details), iso(ctx.now))
    .run();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanName(v: unknown): string {
  const s = typeof v === "string" ? v.trim().slice(0, 120) : "";
  if (!s) throw new AppError(400, "Gib dem Turnier einen Namen.");
  return s;
}
function cleanDate(v: unknown): string {
  if (typeof v !== "string" || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) throw new AppError(400, "Gib ein gültiges Datum an.");
  return v;
}

export async function createTournament(ctx: Ctx, actor: string, input: { name: unknown; datum: unknown; config?: TurnierConfig | null; eventId?: string | null }): Promise<TournamentRow> {
  const name = cleanName(input.name);
  const datum = cleanDate(input.datum);
  const config = completeConfig(input.config ?? defaultConfig(name, datum));
  config.meta.name = name;
  config.meta.datum = datum;
  if (!input.config) config.meta.seed = Math.floor(Math.random() * 2 ** 31);
  const id = newId();
  const now = iso(ctx.now);
  await ctx.env.DB.prepare(
    `INSERT INTO tournament (id, name, datum, event_id, status, config, plan, runtime, version, revision, entry_token, entry_pin, entry_enabled,
       public_token, public_enabled, created_at, created_by, updated_at, updated_by)
     VALUES (?, ?, ?, ?, 'entwurf', ?, '{"groups":{}}', '{}', 1, 1, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
  )
    .bind(id, name, datum, input.eventId ?? null, JSON.stringify(config), randomToken(), randomPin(), randomToken(), now, actor, now, actor)
    .run();
  await audit(ctx, id, "angelegt", actor, { name, datum });
  return getRow(ctx, id);
}

/** Konfiguration und Plan speichern. version schützt vor gleichzeitigem Bearbeiten. */
export async function saveTournament(
  ctx: Ctx,
  actor: string,
  id: string,
  input: { version: unknown; config: unknown; plan: unknown; runtime: unknown; eventId?: unknown; auditAction?: unknown; auditDetails?: unknown },
): Promise<TournamentRow> {
  const row = await getRow(ctx, id);
  if (input.version !== row.version) {
    throw new AppError(409, "Jemand anderes hat das Turnier inzwischen geändert. Lade die Seite neu, deine letzte Änderung ist nicht gespeichert.", { conflict: "version" });
  }
  if (!input.config || typeof input.config !== "object") throw new AppError(400, "Die Konfiguration fehlt.");
  const config = completeConfig(input.config as TurnierConfig);
  const name = cleanName(config.meta?.name);
  const datum = cleanDate(config.meta?.datum);
  const plan = (input.plan && typeof input.plan === "object" ? input.plan : { groups: {} }) as Plan;
  if (!plan.groups || typeof plan.groups !== "object") throw new AppError(400, "Der Plan ist ungültig.");
  const runtime = input.runtime && typeof input.runtime === "object" ? input.runtime : {};
  const results = await loadResults(ctx, id);
  const status = getStatus(plan, results);
  const eventId = input.eventId === undefined ? row.event_id : typeof input.eventId === "string" && input.eventId ? input.eventId : null;
  const res = await ctx.env.DB.prepare(
    `UPDATE tournament SET name = ?, datum = ?, event_id = ?, status = ?, config = ?, plan = ?, runtime = ?, version = version + 1,
       revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ?`,
  )
    .bind(name, datum, eventId, status, JSON.stringify(config), JSON.stringify(plan), JSON.stringify(runtime), iso(ctx.now), actor, id, row.version)
    .run();
  if (!res.meta.changes) throw new AppError(409, "Jemand anderes hat das Turnier inzwischen geändert. Lade die Seite neu.", { conflict: "version" });
  if (typeof input.auditAction === "string" && input.auditAction) await audit(ctx, id, input.auditAction.slice(0, 60), actor, input.auditDetails);
  return getRow(ctx, id);
}

export async function deleteTournament(ctx: Ctx, id: string): Promise<void> {
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("DELETE FROM result WHERE tournament_id = ?").bind(id),
    ctx.env.DB.prepare("DELETE FROM result_history WHERE tournament_id = ?").bind(id),
    ctx.env.DB.prepare("DELETE FROM entry_session WHERE tournament_id = ?").bind(id),
    ctx.env.DB.prepare("DELETE FROM audit_log WHERE tournament_id = ?").bind(id),
    ctx.env.DB.prepare("DELETE FROM tournament WHERE id = ?").bind(id),
  ]);
}

function findMatch(plan: Plan, matchId: string): Match | null {
  for (const g of Object.values(plan.groups)) for (const r of g.rounds) for (const m of r.matches) if (m.match_id === matchId) return m;
  return null;
}

function scoreValue(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 999) throw new AppError(400, `Fehler: Gib für ${field} eine ganze Zahl ab 0 ein.`);
  return v;
}

export type SaveResultOutcome = { ok: true; result: Ergebnis | null; revision: number } | ResultConflict;

/**
 * Ergebnis speichern oder löschen (team1/team2 null). baseVersion = Version, die das Gerät kannte
 * (0 = kein Ergebnis). Hat inzwischen jemand anderes einen anderen Wert gespeichert, kommt ein
 * Konflikt zurück statt eines stillen Überschreibens. Gleicher Wert gilt als erfolgreich.
 */
export async function saveResult(
  ctx: Ctx,
  row: TournamentRow,
  actor: string,
  matchId: string,
  input: Record<string, unknown>,
): Promise<SaveResultOutcome> {
  const plan = JSON.parse(row.plan) as Plan;
  const match = findMatch(plan, matchId);
  if (!match) throw new AppError(404, "Dieses Match gibt es im aktuellen Plan nicht mehr. Lade die Seite neu.", { conflict: "match" });
  const players = playersOfMatch(match);
  if (!Array.isArray(input.players) || input.players.join(",") !== players.join(",")) {
    return { ok: false, conflict: "players", message: "Die Besetzung dieses Matches wurde inzwischen geändert (Neuplanung). Prüf das Match und trag das Ergebnis erneut ein.", current: null };
  }
  const remove = input.team1 === null && input.team2 === null;
  const team1 = remove ? null : scoreValue(input.team1, "Team 1");
  const team2 = remove ? null : scoreValue(input.team2, "Team 2");
  const baseVersion = typeof input.baseVersion === "number" ? input.baseVersion : 0;

  const current = await ctx.env.DB.prepare("SELECT match_id, team1, team2, players, version, updated_at, updated_by FROM result WHERE tournament_id = ? AND match_id = ?")
    .bind(row.id, matchId)
    .first<ResultRow>();
  const currentPlayersMatch = current ? current.players === JSON.stringify(players) : false;
  const curVersion = current && currentPlayersMatch ? current.version : 0;
  const curResult: Ergebnis | null = current && currentPlayersMatch ? { team1: current.team1, team2: current.team2, players, version: current.version, updatedAt: current.updated_at, updatedBy: current.updated_by } : null;

  const same = remove ? !curResult : curResult && curResult.team1 === team1 && curResult.team2 === team2;
  if (same) return { ok: true, result: curResult, revision: row.revision };
  if (curVersion !== baseVersion && input.force !== true) {
    return { ok: false, conflict: "version", message: "Für dieses Match hat inzwischen jemand anderes ein Ergebnis gespeichert.", current: curResult };
  }

  const version = (current?.version ?? 0) + 1;
  const now = iso(ctx.now);
  const stmts: D1PreparedStatement[] = [];
  if (remove) stmts.push(ctx.env.DB.prepare("DELETE FROM result WHERE tournament_id = ? AND match_id = ?").bind(row.id, matchId));
  else {
    stmts.push(
      ctx.env.DB.prepare(
        `INSERT INTO result (tournament_id, match_id, team1, team2, players, version, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tournament_id, match_id) DO UPDATE SET team1 = excluded.team1, team2 = excluded.team2, players = excluded.players,
           version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      ).bind(row.id, matchId, team1, team2, JSON.stringify(players), version, now, actor),
    );
  }
  stmts.push(
    ctx.env.DB.prepare("INSERT INTO result_history (tournament_id, match_id, team1, team2, players, version, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
      row.id,
      matchId,
      team1,
      team2,
      JSON.stringify(players),
      version,
      actor,
      now,
    ),
  );
  stmts.push(ctx.env.DB.prepare("UPDATE tournament SET revision = revision + 1 WHERE id = ?").bind(row.id));
  await ctx.env.DB.batch(stmts);

  // Status (geplant → laufend → abgeschlossen) nachziehen
  const results = await loadResults(ctx, row.id);
  const status = getStatus(plan, results);
  const updated = await ctx.env.DB.prepare("UPDATE tournament SET status = ? WHERE id = ? RETURNING revision").bind(status, row.id).first<{ revision: number }>();
  return { ok: true, result: results[matchId] ?? null, revision: updated?.revision ?? row.revision + 1 };
}

export async function resultHistory(ctx: Ctx, tournamentId: string): Promise<HistoryEntry[]> {
  const { results } = await ctx.env.DB.prepare(
    "SELECT match_id, team1, team2, version, actor, created_at FROM result_history WHERE tournament_id = ? ORDER BY id DESC LIMIT 500",
  )
    .bind(tournamentId)
    .all<{ match_id: string; team1: number | null; team2: number | null; version: number; actor: string; created_at: string }>();
  return results.map((r) => ({ matchId: r.match_id, team1: r.team1, team2: r.team2, version: r.version, actor: r.actor, createdAt: r.created_at }));
}

export async function auditLog(ctx: Ctx, tournamentId: string) {
  const { results } = await ctx.env.DB.prepare("SELECT action, actor, details, created_at FROM audit_log WHERE tournament_id = ? ORDER BY id DESC LIMIT 200")
    .bind(tournamentId)
    .all<{ action: string; actor: string; details: string | null; created_at: string }>();
  return results.map((r) => ({ action: r.action, actor: r.actor, details: r.details ? (JSON.parse(r.details) as unknown) : null, createdAt: r.created_at }));
}

// ---------------------------------------------------------------------------
// Eingabe vor Ort: Freigabe, PIN, Sitzungen
// ---------------------------------------------------------------------------

export async function setEntry(ctx: Ctx, actor: string, id: string, input: { enabled?: unknown; newLink?: unknown; newPin?: unknown }): Promise<void> {
  const row = await getRow(ctx, id);
  const enabled = typeof input.enabled === "boolean" ? input.enabled : !!row.entry_enabled;
  const token = input.newLink === true ? randomToken() : row.entry_token;
  const pin = input.newPin === true || !row.entry_pin ? randomPin() : row.entry_pin;
  const stmts = [
    ctx.env.DB.prepare("UPDATE tournament SET entry_enabled = ?, entry_token = ?, entry_pin = ?, pin_failures = 0, pin_locked_until = NULL WHERE id = ?").bind(
      enabled ? 1 : 0,
      token,
      pin,
      id,
    ),
  ];
  // Neuer Link, neue PIN oder Sperren meldet alle Geräte ab.
  if (!enabled || token !== row.entry_token || pin !== row.entry_pin) stmts.push(ctx.env.DB.prepare("DELETE FROM entry_session WHERE tournament_id = ?").bind(id));
  await ctx.env.DB.batch(stmts);
  await audit(ctx, id, "eingabe", actor, { enabled, neuerLink: token !== row.entry_token, neuePin: pin !== row.entry_pin });
}

export async function setLive(ctx: Ctx, actor: string, id: string, input: { enabled?: unknown; newLink?: unknown }): Promise<void> {
  const row = await getRow(ctx, id);
  const enabled = typeof input.enabled === "boolean" ? input.enabled : !!row.public_enabled;
  const token = input.newLink === true ? randomToken() : row.public_token;
  await ctx.env.DB.prepare("UPDATE tournament SET public_enabled = ?, public_token = ? WHERE id = ?").bind(enabled ? 1 : 0, token, id).run();
  await audit(ctx, id, "live", actor, { enabled, neuerLink: token !== row.public_token });
}

export const SESSION_HOURS = 24;
const MAX_PIN_FAILURES = 5;
const LOCK_MINUTES = 10;

/** PIN prüfen. Nach 5 Fehlversuchen ist die Eingabe 10 Minuten gesperrt. Gibt den Sitzungswert zurück. */
export async function loginEntry(ctx: Ctx, row: TournamentRow, pin: unknown): Promise<string> {
  if (row.pin_locked_until && Date.parse(row.pin_locked_until) > ctx.now.getTime()) {
    throw new AppError(429, "Zu viele falsche Versuche. Warte ein paar Minuten oder frag die Turnierleitung.");
  }
  const given = typeof pin === "string" ? pin.replace(/\s/g, "") : "";
  if (!row.entry_pin || !safeEqual(given, row.entry_pin)) {
    const failures = row.pin_failures + 1;
    const lock = failures >= MAX_PIN_FAILURES ? iso(new Date(ctx.now.getTime() + LOCK_MINUTES * 60_000)) : null;
    await ctx.env.DB.prepare("UPDATE tournament SET pin_failures = ?, pin_locked_until = ? WHERE id = ?").bind(lock ? 0 : failures, lock, row.id).run();
    throw new AppError(401, lock ? "Zu viele falsche Versuche. Die Eingabe ist für 10 Minuten gesperrt." : "Fehler: Die PIN stimmt nicht.");
  }
  const secret = randomToken(24);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE tournament SET pin_failures = 0, pin_locked_until = NULL WHERE id = ?").bind(row.id),
    ctx.env.DB.prepare("INSERT INTO entry_session (id, tournament_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(
      await sha256(secret),
      row.id,
      iso(ctx.now),
      iso(new Date(ctx.now.getTime() + SESSION_HOURS * 3600_000)),
    ),
  ]);
  return secret;
}

export async function hasEntrySession(ctx: Ctx, row: TournamentRow, secret: string | null): Promise<boolean> {
  if (!secret) return false;
  const s = await ctx.env.DB.prepare("SELECT expires_at FROM entry_session WHERE id = ? AND tournament_id = ?").bind(await sha256(secret), row.id).first<{ expires_at: string }>();
  return !!s && Date.parse(s.expires_at) > ctx.now.getTime();
}

export async function logoutEntry(ctx: Ctx, secret: string | null): Promise<void> {
  if (secret) await ctx.env.DB.prepare("DELETE FROM entry_session WHERE id = ?").bind(await sha256(secret)).run();
}
