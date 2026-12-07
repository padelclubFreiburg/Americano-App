/**
 * Routen unter /api (CLAUDE.md, „API“).
 *
 * Öffentlich:
 *   GET  /api/health
 *   GET  /api/live/:token                       Live-Ansicht (wenn freigeschaltet), ?rev= für „nichts Neues“
 *
 * Eingabe vor Ort (Link + PIN, Cookie je Turnier):
 *   GET  /api/entry/:token                      { needsPin } oder Turnierdaten
 *   POST /api/entry/:token/login                { pin }
 *   POST /api/entry/:token/logout
 *   POST /api/entry/:token/results/:matchId     { team1, team2, players, baseVersion }
 *
 * Admin (Cloudflare Access):
 *   GET    /api/admin/me
 *   GET    /api/admin/tournaments               POST { name, datum, config?, eventId? }
 *   GET    /api/admin/tournaments/:id           PUT { version, config, plan, runtime, eventId?, auditAction? }   DELETE
 *   POST   /api/admin/tournaments/:id/duplicate
 *   POST   /api/admin/tournaments/:id/results/:matchId
 *   GET    /api/admin/tournaments/:id/history
 *   POST   /api/admin/tournaments/:id/entry     { enabled?, newLink?, newPin? }
 *   POST   /api/admin/tournaments/:id/live      { enabled?, newLink? }
 *   GET    /api/admin/events                    GET /api/admin/events/:eventId/participants
 */
import { completeConfig, type Plan, type TurnierConfig } from "../engine";
import type { SharedDoc } from "../shared/api";
import { requireAdmin } from "./access";
import type { Ctx } from "./env";
import { listEvents, listParticipants, setDevVariant } from "./events";
import { AppError } from "./lib/errors";
import { assertSameOrigin, getCookie, json, readJson } from "./lib/http";
import {
  auditLog,
  createTournament,
  deleteTournament,
  getRow,
  hasEntrySession,
  listTournaments,
  loadResults,
  loginEntry,
  logoutEntry,
  resultHistory,
  rowByEntryToken,
  rowByPublicToken,
  saveResult,
  saveTournament,
  SESSION_HOURS,
  setEntry,
  setLive,
  toDoc,
  toSummary,
} from "./store";

type Row = Awaited<ReturnType<typeof getRow>>;

/** Für Eingabe und Live-Ansicht: nur Namen, kein Level, kein Geschlecht, keine Anmelde-id. */
async function sharedDoc(ctx: Ctx, row: Row): Promise<SharedDoc> {
  const config = completeConfig(JSON.parse(row.config) as TurnierConfig);
  for (const g of config.gruppen) g.spieler = g.spieler.map((p) => ({ id: p.id, name: p.name, ab: p.ab ?? null, bis: p.bis ?? null }));
  const runtime = JSON.parse(row.runtime || "{}") as { rankingModePinned?: SharedDoc["runtime"]["rankingModePinned"] };
  return {
    id: row.id,
    name: row.name,
    datum: row.datum,
    status: row.status as SharedDoc["status"],
    config,
    plan: JSON.parse(row.plan) as Plan,
    runtime: { rankingModePinned: runtime.rankingModePinned ?? {} },
    results: await loadResults(ctx, row.id),
    revision: row.revision,
  };
}

const cookieName = (row: Row) => `pcf_eingabe_${row.id.slice(0, 8)}`;

function sessionCookie(row: Row, token: string, value: string, maxAge: number, secure: boolean): string {
  return `${cookieName(row)}=${encodeURIComponent(value)}; Path=/api/entry/${token}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function unchanged(url: URL, revision: number): Response | null {
  const rev = Number(url.searchParams.get("rev"));
  return Number.isFinite(rev) && rev === revision ? json({ ok: true, unchanged: true, revision }) : null;
}

export async function route(request: Request, ctx: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== "api") throw new AppError(404, "Nicht gefunden.");
  const rest = parts.slice(1);
  const method = request.method;
  if (!["GET", "HEAD", "POST", "PUT", "DELETE"].includes(method)) throw new AppError(405, "Methode nicht erlaubt.");
  if (method !== "GET" && method !== "HEAD") assertSameOrigin(request, ctx.env);
  const secure = url.protocol === "https:";

  if (rest[0] === "health" && rest.length === 1) {
    return json({ ok: true, version: ctx.env.APP_VERSION ?? "dev", environment: ctx.env.ENVIRONMENT });
  }

  // Nur lokal/Test: Testdaten der Event-Anmeldungen umschalten
  if (rest[0] === "dev" && rest[1] === "events-variant" && method === "POST" && ctx.env.ENVIRONMENT !== "production") {
    const body = await readJson(request);
    setDevVariant(Number(body.variant) || 1);
    return json({ ok: true });
  }

  if (rest[0] === "live" && rest.length === 2 && method === "GET") {
    const row = await rowByPublicToken(ctx, rest[1]!);
    return unchanged(url, row.revision) ?? json({ ok: true, tournament: await sharedDoc(ctx, row) });
  }

  if (rest[0] === "entry" && rest[1]) {
    const token = rest[1];
    const row = await rowByEntryToken(ctx, token);
    const secret = getCookie(request, cookieName(row));
    if (rest[2] === "login" && method === "POST") {
      const body = await readJson(request, 1000);
      const value = await loginEntry(ctx, row, body.pin);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(row, token, value, SESSION_HOURS * 3600, secure) });
    }
    if (rest[2] === "logout" && method === "POST") {
      await logoutEntry(ctx, secret);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(row, token, "", 0, secure) });
    }
    const authed = await hasEntrySession(ctx, row, secret);
    if (rest.length === 2 && method === "GET") {
      if (!authed) return json({ ok: true, needsPin: true, name: row.name, datum: row.datum });
      return unchanged(url, row.revision) ?? json({ ok: true, tournament: await sharedDoc(ctx, row) });
    }
    if (!authed) throw new AppError(401, "Gib zuerst die PIN ein.", { needsPin: true });
    if (rest[2] === "results" && rest[3] && method === "POST") {
      const body = await readJson(request, 5000);
      return json(await saveResult(ctx, row, "Eingabe vor Ort", rest[3], body));
    }
    throw new AppError(404, "Nicht gefunden.");
  }

  if (rest[0] === "admin") {
    const actor = await requireAdmin(request, ctx.env, ctx.now);
    const a = rest.slice(1);
    if (a[0] === "me" && method === "GET") return json({ ok: true, email: actor });

    if (a[0] === "events") {
      if (a.length === 1 && method === "GET") return json({ ok: true, events: await listEvents(ctx.env) });
      if (a.length === 3 && a[2] === "participants" && method === "GET") return json({ ok: true, participants: await listParticipants(ctx.env, a[1]!) });
      throw new AppError(404, "Nicht gefunden.");
    }

    if (a[0] === "tournaments") {
      if (a.length === 1) {
        if (method === "GET") return json({ ok: true, tournaments: await listTournaments(ctx) });
        if (method === "POST") {
          const body = await readJson(request);
          const row = await createTournament(ctx, actor, {
            name: body.name,
            datum: body.datum,
            config: body.config && typeof body.config === "object" ? (body.config as TurnierConfig) : null,
            eventId: typeof body.eventId === "string" ? body.eventId : null,
          });
          return json({ ok: true, tournament: toSummary(row) }, 201);
        }
      }
      const id = a[1]!;
      if (a.length === 2) {
        if (method === "GET") {
          const row = await getRow(ctx, id);
          return unchanged(url, row.revision) ?? json({ ok: true, tournament: await toDoc(ctx, row, true) });
        }
        if (method === "PUT") {
          const body = await readJson(request);
          const row = await saveTournament(ctx, actor, id, {
            version: body.version,
            config: body.config,
            plan: body.plan,
            runtime: body.runtime,
            eventId: body.eventId,
            auditAction: body.auditAction,
            auditDetails: body.auditDetails,
          });
          return json({ ok: true, tournament: await toDoc(ctx, row, true) });
        }
        if (method === "DELETE") {
          await getRow(ctx, id);
          await deleteTournament(ctx, id);
          return json({ ok: true });
        }
      }
      if (a[2] === "duplicate" && method === "POST") {
        const src = await getRow(ctx, id);
        const config = JSON.parse(src.config) as TurnierConfig;
        config.meta.seed = Math.floor(Math.random() * 2 ** 31);
        const row = await createTournament(ctx, actor, { name: `${src.name} (Kopie)`, datum: src.datum, config, eventId: src.event_id });
        return json({ ok: true, tournament: toSummary(row) }, 201);
      }
      if (a[2] === "results" && a[3] && method === "POST") {
        const body = await readJson(request, 5000);
        return json(await saveResult(ctx, await getRow(ctx, id), actor, a[3], body));
      }
      if (a[2] === "history" && method === "GET") {
        await getRow(ctx, id);
        return json({ ok: true, results: await resultHistory(ctx, id), audit: await auditLog(ctx, id) });
      }
      if (a[2] === "entry" && method === "POST") {
        await setEntry(ctx, actor, id, await readJson(request, 1000));
        return json({ ok: true, tournament: await toDoc(ctx, await getRow(ctx, id), true) });
      }
      if (a[2] === "live" && method === "POST") {
        await setLive(ctx, actor, id, await readJson(request, 1000));
        return json({ ok: true, tournament: await toDoc(ctx, await getRow(ctx, id), true) });
      }
    }
  }

  throw new AppError(404, "Nicht gefunden.");
}
