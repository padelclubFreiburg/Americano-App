/**
 * Zugriff auf die Event-Anmeldungen (Worker pcf-events) über das Service Binding EVENTS.
 * Lokal und in Tests gibt es kein Binding: dann liefern Testdaten (devEvents) Events und Personen.
 */
import type { EventInfo, EventsRpc, Participant, RegistrationStatus } from "../shared/events";
import type { Env } from "./env";
import { AppError } from "./lib/errors";

function rpc(env: Env): EventsRpc {
  if (env.EVENTS) return env.EVENTS;
  if (env.ENVIRONMENT !== "production") return devEvents;
  throw new AppError(503, "Die Verbindung zu den Event-Anmeldungen ist nicht eingerichtet (Service Binding EVENTS fehlt).");
}

function unreachable(err: unknown): AppError {
  if (err instanceof Error && /Event gibt es nicht/.test(err.message)) return new AppError(404, "Dieses Event gibt es in den Anmeldungen nicht (mehr).");
  console.error("Events-RPC fehlgeschlagen", err instanceof Error ? err.message : String(err));
  return new AppError(502, "Die Event-Anmeldungen sind gerade nicht erreichbar. Versuch es gleich noch einmal oder trag die Personen von Hand ein.");
}

export async function listEvents(env: Env): Promise<EventInfo[]> {
  try {
    return await rpc(env).listEvents();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw unreachable(err);
  }
}

export async function listParticipants(env: Env, eventId: string): Promise<Participant[]> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(eventId)) throw new AppError(400, "Ungültige Event-id.");
  try {
    return await rpc(env).listParticipants(eventId);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw unreachable(err);
  }
}

// ---------------------------------------------------------------------------
// Testdaten für lokale Entwicklung und Tests (nie in production)
// ---------------------------------------------------------------------------

const FIRST_W = ["Anna", "Lea", "Sophie", "Marie", "Laura", "Julia", "Nina", "Clara", "Mia", "Lena", "Sara", "Hannah", "Emma"];
const FIRST_M = ["Lukas", "Jonas", "Felix", "Max", "Paul", "Tim", "Jan", "David", "Simon", "Niklas", "Moritz", "Tobias", "Fabian", "Leon", "Elias", "Noah", "Ben", "Finn", "Erik", "Julian", "Philipp", "Kai", "Robin", "Marco", "Stefan", "Dominik", "Sven"];
const LAST = ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Schwarz", "Braun", "Zimmermann", "Krüger", "Hartmann", "Lange", "Werner", "Krause", "Lehmann", "Köhler", "Maier", "Huber", "Kaiser", "Fuchs", "Peters", "Scholz", "Möller", "Weiß", "Jung", "Hahn", "Vogel", "Friedrich", "Keller", "Günther"];

/** Variante der Testdaten: 1 = nach der Losung, 2 = zwei Abmeldungen, eine Person rückt nach, ein Level geändert */
let devVariant = 1;
export function setDevVariant(v: number): void {
  devVariant = v;
}

function devParticipants(eventId: string): Participant[] {
  if (eventId !== "winter-americano-2026" && eventId !== "test-americano") return [];
  const count = eventId === "winter-americano-2026" ? 41 : 14;
  const out: Participant[] = [];
  let w = 0;
  let m = 0;
  for (let i = 0; i < count; i++) {
    const female = i % 3 === 1;
    const firstName = female ? FIRST_W[w++ % FIRST_W.length]! : FIRST_M[m++ % FIRST_M.length]!;
    const lastName = LAST[(i * 7) % LAST.length]!;
    const level = i % 11 === 10 ? null : Math.round((1.2 + ((i * 37) % 45) / 10) * 100) / 100;
    const status: RegistrationStatus = eventId === "winter-americano-2026" ? (i < 36 ? "confirmed" : i < 40 ? "waitlist" : "cancelled") : "confirmed";
    out.push({
      registrationId: `${eventId}-reg-${String(i + 1).padStart(3, "0")}`,
      firstName,
      lastName,
      gender: i % 17 === 16 ? "Divers" : female ? "Weiblich" : "Männlich",
      level,
      status,
      rank: i + 1,
      seeded: i < 2,
    });
    if (devVariant === 2 && eventId === "winter-americano-2026") {
      const p = out[out.length - 1]!;
      if (i === 4 || i === 20) p.status = "cancelled";
      if (i === 36) p.status = "confirmed";
      if (i === 7) p.level = 4.9;
    }
  }
  return out;
}

export const devEvents: EventsRpc = {
  async listEvents() {
    return ["winter-americano-2026", "test-americano"].map((id) => {
      const people = devParticipants(id);
      const counts: EventInfo["counts"] = {};
      for (const p of people) counts[p.status] = (counts[p.status] ?? 0) + 1;
      return id === "winter-americano-2026"
        ? { id, name: "Winter-Americano 2026", date: "Samstag, 19.12.2026", mode: "lottery" as const, capacity: 36, counts }
        : { id, name: "Test-Americano (nur lokal)", date: "Sonntag, 10.1.2027", mode: "first_come" as const, capacity: 16, counts };
    });
  },
  async listParticipants(eventId: string) {
    return devParticipants(eventId);
  },
};
