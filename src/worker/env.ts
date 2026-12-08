/** Bindings und Variablen des Workers (wrangler.jsonc). */
import type { EventsRpc } from "../shared/events";

export type Environment = "development" | "test" | "production";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Service Binding mit RPC zum Worker pcf-events, nur in production */
  EVENTS?: EventsRpc;
  ENVIRONMENT: Environment;
  /** Adresse der App ohne Schrägstrich am Ende, z. B. https://americano.padelclub-freiburg.de */
  PUBLIC_URL: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /** Worker-Secret, optional: kommagetrennte Admin-Adressen, zusätzlich zur Regel in Access */
  ADMIN_EMAILS?: string;
  /** Commit beim Deploy (wrangler deploy --var APP_VERSION:…), für /api/health */
  APP_VERSION?: string;
}

export interface Ctx {
  env: Env;
  now: Date;
  waitUntil(promise: Promise<unknown>): void;
}
