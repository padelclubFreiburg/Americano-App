/**
 * Admin-Zugang über Cloudflare Access (Zero Trust). Vorlage: vereinswebsite, events/src/admin/access.ts.
 * Access steht vor /admin* und /api/admin/* und schickt bei jeder Anfrage ein signiertes JWT mit
 * (Header Cf-Access-Jwt-Assertion). Der Worker prüft es selbst (Signatur, Audience, Aussteller,
 * Ablauf), damit die Admin-API auch dann zu bleibt, wenn Access einmal falsch eingerichtet ist.
 * Optional schränkt das Worker-Secret ADMIN_EMAILS die Adressen zusätzlich ein.
 */
import type { Env } from "./env";
import { AppError } from "./lib/errors";

interface AccessPayload {
  aud?: string | string[];
  email?: string;
  exp?: number;
  nbf?: number;
  iss?: string;
}

interface Jwk extends JsonWebKey {
  kid?: string;
}

let keyCache: { team: string; fetchedAt: number; keys: Map<string, CryptoKey> } | null = null;
const KEY_CACHE_MS = 60 * 60 * 1000;

function teamOrigin(env: Env): string {
  const host = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return `https://${host}`;
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson<T>(s: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s))) as T;
}

async function signingKey(env: Env, kid: string): Promise<CryptoKey | undefined> {
  const team = teamOrigin(env);
  const fresh = keyCache && keyCache.team === team && Date.now() - keyCache.fetchedAt < KEY_CACHE_MS;
  if (fresh && keyCache!.keys.has(kid)) return keyCache!.keys.get(kid);

  // Unbekannte kid oder Cache alt: Schlüssel neu laden (Access rotiert sie regelmäßig).
  const res = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access-Zertifikate nicht ladbar: HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== "RSA") continue;
    keys.set(jwk.kid, await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  keyCache = { team, fetchedAt: Date.now(), keys };
  return keys.get(kid);
}

function tokenFrom(request: Request): string | null {
  const header = request.headers.get("Cf-Access-Jwt-Assertion");
  if (header) return header;
  const cookie = request.headers.get("Cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return match ? decodeURIComponent(match[1]!) : null;
}

/** Prüft den Admin-Zugang und gibt die Mail-Adresse der Person zurück (für das Protokoll). */
export async function requireAdmin(request: Request, env: Env, now: Date): Promise<string> {
  if (env.ENVIRONMENT === "development" && !env.ACCESS_AUD) {
    // Nur lokal ohne Access: feste Kennung, damit sich der Admin-Bereich testen lässt.
    return request.headers.get("X-Dev-Admin") ?? "dev@localhost";
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    throw new AppError(503, "Der Admin-Zugang ist noch nicht eingerichtet (Cloudflare Access fehlt in wrangler.jsonc).");
  }
  const denied = new AppError(401, "Melde dich über Cloudflare Access an (Seite neu laden).");
  const token = tokenFrom(request);
  if (!token) throw denied;
  const parts = token.split(".");
  if (parts.length !== 3) throw denied;
  const [h, p, sig] = parts as [string, string, string];

  let header: { alg?: string; kid?: string };
  let payload: AccessPayload;
  try {
    header = b64urlJson(h);
    payload = b64urlJson(p);
  } catch {
    throw denied;
  }
  if (header.alg !== "RS256" || !header.kid) throw denied;

  const key = await signingKey(env, header.kid);
  if (!key) throw denied;
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!valid) throw denied;

  const nowSec = Math.floor(now.getTime() / 1000);
  const aud = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
  if (!aud.includes(env.ACCESS_AUD)) throw denied;
  if (payload.iss !== teamOrigin(env)) throw denied;
  if (!payload.exp || payload.exp < nowSec - 60) throw denied;
  if (payload.nbf && payload.nbf > nowSec + 60) throw denied;

  const email = (payload.email ?? "").toLowerCase();
  if (!email) throw denied;
  if (env.ADMIN_EMAILS) {
    const allowed = env.ADMIN_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(email)) throw new AppError(403, "Deine Adresse ist für den Admin-Bereich nicht freigegeben.");
  }
  return email;
}
