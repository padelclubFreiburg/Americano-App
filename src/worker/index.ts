/**
 * Worker „pcf-americano“: Americano-Turnier-App des Padel Club Freiburg e.V.
 * /api/* übernimmt der Worker, alles andere liefern die statischen Dateien aus dist/ (Single-Page-App).
 * Überblick: CLAUDE.md
 */
import type { Ctx, Env } from "./env";
import { errorResponse } from "./lib/http";
import { RETENTION_CRON, runRetention } from "./retention";
import { route } from "./routes";

/** Lokal und in Tests lässt sich die Uhr per Header verstellen. Nie in production. */
function clock(request: Request, env: Env): Date {
  const override = env.ENVIRONMENT !== "production" ? request.headers.get("X-Test-Now") : null;
  if (override && !Number.isNaN(Date.parse(override))) return new Date(override);
  return new Date();
}

export default {
  async fetch(request, env, executionCtx): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const ctx: Ctx = { env, now: clock(request, env), waitUntil: (p) => executionCtx.waitUntil(p) };
    try {
      return await route(request, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  },

  async scheduled(controller, env, executionCtx): Promise<void> {
    if (controller.cron !== RETENTION_CRON) return;
    executionCtx.waitUntil(
      runRetention(env, new Date()).then((r) => console.log(`Speicherfrist: ${r.tournaments} Turniere, ${r.sessions} Sitzungen gelöscht`)),
    );
  },
} satisfies ExportedHandler<Env>;
