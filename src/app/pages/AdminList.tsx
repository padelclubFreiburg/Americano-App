/** /admin: Turniere auflisten, anlegen (optional mit Event und Vorlage), importieren. */
import { useEffect, useState } from "react";
import { Plus, Upload } from "lucide-react";
import { KLASSISCH_VORLAGE, WINTER_VORLAGE, applyFormat, defaultConfig, normalizeConfig, type TurnierConfig } from "../../engine";
import type { TournamentSummary } from "../../shared/api";
import type { EventInfo } from "../../shared/events";
import { api, errorText } from "../api";
import { Container, Footer, LightHeader } from "../components/Layout";
import { STATUS_LABEL, formatDate } from "../format";
import { navigate, onLinkClick } from "../router";
import { Badge, Button, Card, Dialog, Field, Notice, SelectField, Spinner } from "../ui";

export function AdminHeader({ email }: { email?: string | null }) {
  return (
    <LightHeader
      home="/admin"
      right={
        <span className="flex items-center gap-3">
          {email && <span className="hidden text-text-muted md:inline">{email}</span>}
          <a href="/admin" onClick={onLinkClick} className="font-semibold">
            Turniere
          </a>
        </span>
      }
    />
  );
}

export function useMe(): string | null {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    api<{ email: string }>("/api/admin/me")
      .then((r) => setEmail(r.email))
      .catch(() => setEmail(null));
  }, []);
  return email;
}

export function AdminList() {
  const email = useMe();
  const [list, setList] = useState<TournamentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);

  async function load() {
    try {
      const r = await api<{ tournaments: TournamentSummary[] }>("/api/admin/tournaments");
      setList(r.tournaments);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }
  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <AdminHeader email={email} />
      <main id="inhalt">
        <Container className="py-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="type-hero">Turniere</h1>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setImporting(true)}>
                <Upload className="size-5" strokeWidth={1.75} aria-hidden="true" /> Datei importieren
              </Button>
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Turnier anlegen
              </Button>
            </div>
          </div>
          <div className="mt-6">
            {error && <Notice kind="error">{error}</Notice>}
            {!list && !error && <Spinner />}
            {list && list.length === 0 && <p className="text-text-muted">Noch keine Turniere. Leg das erste an.</p>}
            {list && list.length > 0 && (
              <ul className="grid gap-4 md:grid-cols-2">
                {list.map((t) => (
                  <li key={t.id}>
                    <Card as="article" className="h-full">
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="type-h3">
                          <a href={`/admin/t/${t.id}`} onClick={onLinkClick} className="text-neutraldark">
                            {t.name}
                          </a>
                        </h2>
                        <Badge kind={t.status === "laufend" ? "default" : "muted"}>{STATUS_LABEL[t.status]}</Badge>
                      </div>
                      <p className="mt-1 text-text-muted">
                        {formatDate(t.datum)}
                        {t.eventId ? ` · Event ${t.eventId}` : ""}
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-10 max-w-2xl text-text-muted">
            Turniere werden 5 Jahre nach dem Turniertag automatisch gelöscht, samt Namen und Ergebnissen (Datenschutzerklärung der Vereinsseite).
          </p>
        </Container>
      </main>
      <Footer />
      <CreateDialog open={creating} onClose={() => setCreating(false)} />
      <ImportDialog open={importing} onClose={() => setImporting(false)} />
    </>
  );
}

function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [events, setEvents] = useState<EventInfo[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventId, setEventId] = useState("");
  const [name, setName] = useState("");
  const [datum, setDatum] = useState("");
  const [vorlage, setVorlage] = useState<"winter" | "klassisch" | "leer">("winter");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || events) return;
    api<{ events: EventInfo[] }>("/api/admin/events")
      .then((r) => setEvents(r.events))
      .catch((err) => setEventsError(errorText(err)));
  }, [open, events]);

  function pickEvent(id: string) {
    setEventId(id);
    const ev = events?.find((e) => e.id === id);
    if (ev && !name) setName(ev.name);
    const m = ev?.date.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (m && !datum) setDatum(`${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let config: TurnierConfig = defaultConfig(name, datum, Math.floor(Math.random() * 2 ** 31));
      if (vorlage === "winter") config = applyFormat(config, WINTER_VORLAGE);
      if (vorlage === "klassisch") config = applyFormat(config, KLASSISCH_VORLAGE);
      const r = await api<{ tournament: TournamentSummary }>("/api/admin/tournaments", { body: { name, datum, config, eventId: eventId || null } });
      navigate(`/admin/t/${r.tournament.id}${eventId ? "?tab=teilnehmende&import=1" : ""}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Turnier anlegen">
      <form onSubmit={submit} className="space-y-4">
        <SelectField label="Event mit Anmeldungen" help="Die Personen kannst du danach direkt übernehmen." value={eventId} onChange={(e) => pickEvent(e.target.value)}>
          <option value="">Ohne Event (Personen von Hand eintragen)</option>
          {events?.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name} ({ev.date}, {ev.counts.confirmed ?? 0} dabei)
            </option>
          ))}
        </SelectField>
        {eventsError && <Notice kind="warning">{eventsError}</Notice>}
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        <Field label="Datum" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} required />
        <SelectField label="Format" value={vorlage} onChange={(e) => setVorlage(e.target.value as typeof vorlage)}>
          <option value="winter">Feste Gruppen im Wechsel (3 Gruppen, 3 Courts, 10–13 Uhr, 12 Min.)</option>
          <option value="klassisch">Klassisch (eine Gruppe, Pausen nach Bedarf)</option>
          <option value="leer">Leer (alles selbst einstellen)</option>
        </SelectField>
        <p className="text-text-muted">Zeiten, Courts und Gruppen kannst du danach unter „Format“ anpassen.</p>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Lege an …" : "Turnier anlegen"}
          </Button>
          <Button onClick={onClose}>Abbrechen</Button>
        </div>
      </form>
    </Dialog>
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function onFile(file: File) {
    setError(null);
    try {
      const raw = JSON.parse(await file.text()) as Record<string, unknown>;
      // Export dieser App ({ config, … }) oder Konfiguration der alten App
      const cfgRaw = raw.format === "pcf-americano" ? raw.config : raw;
      const config = normalizeConfig(cfgRaw);
      const r = await api<{ tournament: TournamentSummary }>("/api/admin/tournaments", { body: { name: config.meta.name, datum: config.meta.datum, config } });
      navigate(`/admin/t/${r.tournament.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Datei importieren">
      <p className="mb-4 text-text-muted">JSON-Datei aus dieser App („Exportieren“) oder eine Konfiguration der bisherigen App. Ergebnisse werden nicht übernommen.</p>
      <label className="mb-2 block font-semibold" htmlFor="import-datei">
        Datei
      </label>
      <input id="import-datei" type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} className="block w-full" />
      {error && <Notice kind="error" className="mt-4">{error}</Notice>}
    </Dialog>
  );
}
