/**
 * Speicherfrist (Datenschutzerklärung der Vereinsseite): Turniere samt Namen, Ergebnissen und
 * Protokoll werden 5 Jahre nach dem Turniertag gelöscht. Abgelaufene Eingabe-Sitzungen sofort.
 * Läuft täglich per Cron (wrangler.jsonc).
 */
import type { Env } from "./env";

export const RETENTION_YEARS = 5;
export const RETENTION_CRON = "45 2 * * *";

/** Stichtag: Turniere mit datum < cutoff werden gelöscht. */
export function retentionCutoff(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear() - RETENTION_YEARS, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

export async function runRetention(env: Env, now: Date): Promise<{ tournaments: number; sessions: number }> {
  const cutoff = retentionCutoff(now);
  const { results } = await env.DB.prepare("SELECT id FROM tournament WHERE datum < ?").bind(cutoff).all<{ id: string }>();
  for (const { id } of results) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM result WHERE tournament_id = ?").bind(id),
      env.DB.prepare("DELETE FROM result_history WHERE tournament_id = ?").bind(id),
      env.DB.prepare("DELETE FROM entry_session WHERE tournament_id = ?").bind(id),
      env.DB.prepare("DELETE FROM audit_log WHERE tournament_id = ?").bind(id),
      env.DB.prepare("DELETE FROM tournament WHERE id = ?").bind(id),
    ]);
  }
  const sessions = await env.DB.prepare("DELETE FROM entry_session WHERE expires_at < ?").bind(now.toISOString()).run();
  return { tournaments: results.length, sessions: sessions.meta.changes ?? 0 };
}
