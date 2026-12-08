/** Aufrufe an den Worker. Fehler kommen als ApiError mit der Meldung des Workers (Du-Form). */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
  /** Keine Verbindung (offline, Zeitüberschreitung) */
  get offline(): boolean {
    return this.status === 0;
  }
}

export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 15000);
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: init.body === undefined ? {} : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: "same-origin",
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, "Keine Verbindung. Prüf das Netz, die Eingabe wird später erneut versucht.");
  } finally {
    clearTimeout(timer);
  }
  // Cloudflare Access leitet abgelaufene Sitzungen auf die Anmeldung um (HTML statt JSON).
  const type = res.headers.get("Content-Type") ?? "";
  if (!type.includes("application/json")) {
    if (res.status === 401 || res.status === 403 || res.redirected) throw new ApiError(401, "Deine Anmeldung ist abgelaufen. Lade die Seite neu und melde dich an.");
    throw new ApiError(res.status, `Unerwartete Antwort vom Server (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, typeof data.error === "string" ? data.error : `Fehler (HTTP ${res.status})`, data);
  return data as T;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
