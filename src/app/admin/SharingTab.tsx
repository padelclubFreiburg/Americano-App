/** Freigaben: Eingabe-Link mit PIN für die Person, die vor Ort einträgt, und die öffentliche Live-Ansicht. */
import { useState } from "react";
import { Copy } from "lucide-react";
import type { TournamentDoc } from "../../shared/api";
import { api, errorText } from "../api";
import { QrCode } from "../components/QrCode";
import { Badge, Button, Card, Notice } from "../ui";
import type { AdminDocState } from "./useAdminDoc";

function CopyLine({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded-sm border border-border bg-white px-3 py-2 break-all">{value}</code>
      <Button
        aria-label="Link kopieren"
        className="px-3"
        onClick={async () => {
          await navigator.clipboard.writeText(value).catch(() => undefined);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Copy className="size-5" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <span className="sr-only" role="status">
        {copied ? "Kopiert" : ""}
      </span>
    </div>
  );
}

export function SharingTab({ state, doc }: { state: AdminDocState; doc: TournamentDoc }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const origin = location.origin;
  const entryUrl = doc.entry ? `${origin}/eingabe/${doc.entry.token}` : "";
  const liveUrl = doc.live ? `${origin}/live/${doc.live.token}` : "";

  async function post(path: "entry" | "live", body: Record<string, unknown>, question?: string) {
    if (question && !confirm(question)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ tournament: TournamentDoc }>(`/api/admin/tournaments/${doc.id}/${path}`, { body });
      state.setDoc(r.tournament);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h3">Ergebniseingabe vor Ort</h2>
          {doc.entry?.enabled ? <Badge>freigeschaltet</Badge> : <Badge kind="muted">gesperrt</Badge>}
        </div>
        <p className="mt-1 max-w-2xl text-text-muted">Für die Person, die am Turniertag die Ergebnisse einträgt: Link oder QR-Code öffnen, PIN eingeben. Das Gerät bleibt 24 Stunden angemeldet. Neuer Link, neue PIN oder Sperren meldet alle Geräte ab.</p>
        {doc.entry?.enabled ? (
          <div className="mt-4 grid gap-6 md:grid-cols-[auto_1fr]">
            <QrCode value={entryUrl} label="QR-Code zur Ergebniseingabe" />
            <div className="space-y-4">
              <CopyLine value={entryUrl} />
              <p>
                <span className="font-semibold">PIN:</span> <span className="type-big-number ml-2 text-4xl tracking-widest">{doc.entry.pin}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void post("entry", { newPin: true }, "Neue PIN erzeugen? Angemeldete Geräte müssen sich neu anmelden.")}>
                  Neue PIN
                </Button>
                <Button disabled={busy} onClick={() => void post("entry", { newLink: true }, "Neuen Link erzeugen? Der alte Link gilt dann nicht mehr.")}>
                  Neuer Link
                </Button>
                <Button disabled={busy} onClick={() => void post("entry", { enabled: false })}>
                  Eingabe sperren
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <Button variant="primary" className="mt-4" disabled={busy} onClick={() => void post("entry", { enabled: true })}>
            Eingabe freischalten
          </Button>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h3">Live-Ansicht für Spieler:innen</h2>
          {doc.live?.enabled ? <Badge kind="live">Live</Badge> : <Badge kind="muted">aus</Badge>}
        </div>
        <p className="mt-1 max-w-2xl text-text-muted">
          Spielplan, aktuelle Runde und Rangliste zum Mitlesen, ohne Anmeldung. Zu sehen sind nur Namen und Ergebnisse, kein Level. Schalte sie am Turniertag frei (z. B. QR-Code am Court) und
          danach wieder ab.
        </p>
        {doc.live?.enabled ? (
          <div className="mt-4 grid gap-6 md:grid-cols-[auto_1fr]">
            <QrCode value={liveUrl} label="QR-Code zur Live-Ansicht" />
            <div className="space-y-4">
              <CopyLine value={liveUrl} />
              <div className="flex flex-wrap gap-2">
                <a href={liveUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-touch items-center font-semibold">
                  Live-Ansicht öffnen
                </a>
                <Button disabled={busy} onClick={() => void post("live", { newLink: true }, "Neuen Link erzeugen? Der alte Link gilt dann nicht mehr.")}>
                  Neuer Link
                </Button>
                <Button disabled={busy} onClick={() => void post("live", { enabled: false })}>
                  Live-Ansicht abschalten
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <Button variant="primary" className="mt-4" disabled={busy} onClick={() => void post("live", { enabled: true })}>
            Live-Ansicht freischalten
          </Button>
        )}
      </Card>
    </div>
  );
}
