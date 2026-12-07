import type { Env } from "../env";
import { AppError } from "./errors";

const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", ...headers } });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) return json({ ok: false, error: err.message, ...(err.data ?? {}) }, err.status);
  console.error("Unerwarteter Fehler", err instanceof Error ? (err.stack ?? err.message) : String(err));
  return json({ ok: false, error: "Da ist etwas schiefgelaufen. Versuch es bitte gleich noch einmal." }, 500);
}

/** Liest einen JSON-Body (höchstens maxBytes) als Objekt. */
export async function readJson(request: Request, maxBytes = 2_000_000): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new AppError(413, "Die Anfrage ist zu groß.");
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new AppError(400, "Die Anfrage ist ungültig.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new AppError(400, "Die Anfrage ist ungültig.");
  return data as Record<string, unknown>;
}

export function allowedOrigins(env: Env, request: Request): Set<string> {
  const origins = new Set<string>([new URL(request.url).origin]);
  try {
    origins.add(new URL(env.PUBLIC_URL).origin);
  } catch {
    /* PUBLIC_URL fehlt */
  }
  if (env.ENVIRONMENT !== "production") {
    for (const port of ["5173", "8787", "4173"]) {
      origins.add(`http://localhost:${port}`);
      origins.add(`http://127.0.0.1:${port}`);
    }
  }
  return origins;
}

/** Schreibende Anfragen nur von der App selbst (Schutz gegen fremde Seiten mit fremden Cookies). */
export function assertSameOrigin(request: Request, env: Env): void {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(env, request).has(origin)) throw new AppError(403, "Diese Anfrage ist von hier aus nicht erlaubt.");
}

export function getCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get("Cookie") ?? "";
  for (const part of cookie.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
