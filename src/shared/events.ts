/**
 * Schnittstelle zum Worker pcf-events (Repo vereinswebsite, events/src/rpc.ts) über ein
 * Service Binding mit RPC. Übergeben werden nur Daten, die die Turnier-App braucht:
 * keine E-Mail-Adressen und keine Telefonnummern.
 */

export type RegistrationStatus = "registered" | "confirmed" | "waitlist" | "cancelled" | "excluded";

export interface EventInfo {
  id: string;
  name: string;
  /** z. B. „Samstag, 19.12.2026“ */
  date: string;
  mode: "lottery" | "first_come";
  capacity: number;
  /** Zahl der Anmeldungen je Status */
  counts: Partial<Record<RegistrationStatus, number>>;
}

export interface Participant {
  registrationId: string;
  firstName: string;
  lastName: string;
  /** „Weiblich“, „Männlich“, „Divers“ oder null */
  gender: string | null;
  /** Playtomic-Level 0–7 */
  level: number | null;
  status: RegistrationStatus;
  /** Los- bzw. Anmeldereihenfolge (auch Platz auf der Warteliste) */
  rank: number | null;
  seeded: boolean;
}

export interface EventsRpc {
  listEvents(): Promise<EventInfo[]>;
  listParticipants(eventId: string): Promise<Participant[]>;
}
