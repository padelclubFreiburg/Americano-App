/**
 * Ergebniseingabe vor Ort: /eingabe/:token. Erst PIN, dann Runde für Runde eintragen.
 * Funktioniert bei schlechtem Netz: Ergebnisse warten im Gerät und werden nachgeschickt.
 */
import { useCallback, useMemo, useState } from "react";
import type { Ergebnis } from "../../engine";
import type { SharedDoc } from "../../shared/api";
import { api, ApiError, errorText } from "../api";
import { EntryBoard, SyncStatus, currentSlotIndex, mergedResults } from "../components/EntryBoard";
import { Container, DarkHeader, Footer } from "../components/Layout";
import { PersonSchedule, PlayerSearch, RankingView, ScheduleView } from "../components/Views";
import { formatDate } from "../format";
import { usePolledDoc, useResultQueue } from "../sync";
import { Button, Dialog, Field, Notice, Spinner, Tabs } from "../ui";

type EntryResponse = { ok: true; needsPin: true; name: string; datum: string } | { ok: true; tournament: SharedDoc } | { ok: true; unchanged: true };

export function EntryPage({ token }: { token: string }) {
  const [needsPin, setNeedsPin] = useState<{ name: string; datum: string } | null>(null);
  const base = `/api/entry/${encodeURIComponent(token)}`;

  const fetcher = useCallback(
    async (rev: number | null) => {
      try {
        const res = await api<EntryResponse>(`${base}${rev != null ? `?rev=${rev}` : ""}`);
        if ("needsPin" in res) {
          setNeedsPin({ name: res.name, datum: res.datum });
          return null;
        }
        setNeedsPin(null);
        return "tournament" in res ? res.tournament : null;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setNeedsPin((p) => p ?? { name: "", datum: "" });
        throw err;
      }
    },
    [base],
  );

  const polled = usePolledDoc<SharedDoc>(fetcher, `pcf-eingabe:${token}:doc`, 5000);
  const doc = polled.doc;

  const onSaved = useCallback(
    (matchId: string, result: Ergebnis | null) => {
      if (!polled.doc) return;
      const results = { ...polled.doc.results };
      if (result) results[matchId] = result;
      else delete results[matchId];
      polled.setDoc({ ...polled.doc, results });
    },
    [polled],
  );
  const endpoint = useCallback((matchId: string) => `${base}/results/${encodeURIComponent(matchId)}`, [base]);
  const queue = useResultQueue(`pcf-eingabe:${token}`, endpoint, onSaved);

  if (needsPin && !doc) return <PinScreen base={base} info={needsPin} onDone={() => void polled.reload()} />;
  if (!doc) {
    return (
      <Shell title="Ergebnisse">
        {polled.loading ? <Spinner /> : <Notice kind="error">{polled.error ?? "Das Turnier konnte nicht geladen werden."}</Notice>}
      </Shell>
    );
  }
  return <EntryMain doc={doc} queue={queue} polled={polled} needsPin={!!needsPin} base={base} />;
}

function Shell({ title, subtitle, children, header }: { title: string; subtitle?: string; children: React.ReactNode; header?: React.ReactNode }) {
  return (
    <>
      <DarkHeader title={title} subtitle={subtitle}>
        {header}
      </DarkHeader>
      <main id="inhalt">
        <Container className="py-6">{children}</Container>
      </main>
      <Footer />
    </>
  );
}

function PinScreen({ base, info, onDone }: { base: string; info: { name: string; datum: string }; onDone: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/login`, { body: { pin } });
      onDone();
    } catch (err) {
      setError(errorText(err).replace(/^Fehler:\s*/, ""));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell title={info.name || "Ergebniseingabe"} subtitle={info.datum ? formatDate(info.datum) : undefined}>
      <form onSubmit={submit} className="mx-auto max-w-sm space-y-4">
        <h2 className="type-h2">Ergebnisse eintragen</h2>
        <p className="text-text-muted">Gib die PIN ein, die du von der Turnierleitung bekommen hast. Danach bleibt dieses Gerät für 24 Stunden angemeldet.</p>
        <Field label="PIN" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" value={pin} onChange={(e) => setPin(e.target.value)} error={error} autoFocus required />
        <Button type="submit" variant="primary" className="w-full" disabled={busy || pin.trim().length < 4}>
          {busy ? "Prüfe …" : "Weiter zur Eingabe"}
        </Button>
      </form>
    </Shell>
  );
}

type Tab = "eingabe" | "plan" | "rangliste";

function EntryMain({ doc, queue, polled, needsPin, base }: { doc: SharedDoc; queue: ReturnType<typeof useResultQueue>; polled: ReturnType<typeof usePolledDoc<SharedDoc>>; needsPin: boolean; base: string }) {
  const [tab, setTab] = useState<Tab>("eingabe");
  const [person, setPerson] = useState<string | null>(null);
  const shown = useMemo(() => mergedResults(doc.results, queue), [doc.results, queue]);
  const currentNr = currentSlotIndex(doc.plan, shown) + 1;
  const personName = person ? doc.config.gruppen.flatMap((g) => g.spieler).find((p) => p.id === person)?.name : "";

  return (
    <Shell
      title={doc.name}
      subtitle={`${formatDate(doc.datum)} · Ergebniseingabe`}
      header={
        <div className="rounded-sm border border-white/20 bg-neutraldark px-3 py-2 text-white">
          <SyncStatus queue={queue} stale={polled.stale} lastSync={polled.lastSync} onDark />
        </div>
      }
    >
      {needsPin && (
        <Notice kind="warning" className="mb-4">
          Die Anmeldung dieses Geräts ist abgelaufen oder wurde zurückgesetzt. <a href={location.pathname}>Neu laden und PIN eingeben</a>
        </Notice>
      )}
      <Tabs
        label="Bereiche"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "eingabe", label: "Eingabe" },
          { id: "plan", label: "Spielplan" },
          { id: "rangliste", label: "Rangliste" },
        ]}
      />
      <div className="mt-6">
        {tab === "eingabe" && <EntryBoard config={doc.config} plan={doc.plan} results={doc.results} queue={queue} />}
        {tab === "plan" && (
          <div className="space-y-6">
            <PlayerSearch config={doc.config} onSelect={setPerson} />
            <ScheduleView config={doc.config} plan={doc.plan} results={shown} currentSlotNr={currentNr} onPlayer={setPerson} />
          </div>
        )}
        {tab === "rangliste" && <RankingView config={doc.config} plan={doc.plan} results={shown} pinned={doc.runtime.rankingModePinned} onPlayer={setPerson} />}
      </div>
      <div className="no-print mt-10">
        <Button
          variant="quiet"
          onClick={async () => {
            if (queue.pending.length && !confirm("Es warten noch Ergebnisse im Gerät. Trotzdem abmelden? Sie gehen dann verloren.")) return;
            await api(`${base}/logout`, { body: {} }).catch(() => undefined);
            location.reload();
          }}
        >
          Gerät abmelden
        </Button>
      </div>
      <Dialog open={!!person} title={personName ?? ""} onClose={() => setPerson(null)}>
        {person && <PersonSchedule config={doc.config} plan={doc.plan} results={shown} playerId={person} />}
      </Dialog>
    </Shell>
  );
}
