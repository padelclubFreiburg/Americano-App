/** /admin/t/:id: ein Turnier mit allen Bereichen. Der aktive Bereich steht in ?tab=. */
import { useCallback, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { hasPlan, type Ergebnis, type RankingMode } from "../../engine";
import { FormatTab } from "../admin/FormatTab";
import { HistoryTab } from "../admin/HistoryTab";
import { ParticipantsTab } from "../admin/ParticipantsTab";
import { PlanTab } from "../admin/PlanTab";
import { SharingTab } from "../admin/SharingTab";
import { useAdminDoc } from "../admin/useAdminDoc";
import { EntryBoard, SyncStatus, mergedResults } from "../components/EntryBoard";
import { Container, Footer } from "../components/Layout";
import { PersonSchedule, RankingView } from "../components/Views";
import { STATUS_LABEL, formatDate } from "../format";
import { navigate, onLinkClick, useLocation } from "../router";
import { useResultQueue } from "../sync";
import { Badge, Button, Dialog, Notice, Spinner, Tabs } from "../ui";
import { AdminHeader, useMe } from "./AdminList";

type Tab = "teilnehmende" | "format" | "plan" | "ergebnisse" | "rangliste" | "freigaben" | "verlauf";
const TABS: { id: Tab; label: string }[] = [
  { id: "teilnehmende", label: "Teilnehmende" },
  { id: "format", label: "Format" },
  { id: "plan", label: "Spielplan" },
  { id: "ergebnisse", label: "Ergebnisse" },
  { id: "rangliste", label: "Rangliste" },
  { id: "freigaben", label: "Freigaben" },
  { id: "verlauf", label: "Verlauf" },
];

export function AdminTournament({ id }: { id: string }) {
  const email = useMe();
  const { search } = useLocation();
  const state = useAdminDoc(id);
  const doc = state.doc;
  const tabParam = search.get("tab") as Tab | null;
  const tab: Tab = tabParam && TABS.some((t) => t.id === tabParam) ? tabParam : doc && hasPlan(doc.plan) ? "plan" : "teilnehmende";
  const [person, setPerson] = useState<string | null>(null);

  const onSaved = useCallback(
    (matchId: string, result: Ergebnis | null) => {
      if (!state.doc) return;
      const results = { ...state.doc.results };
      if (result) results[matchId] = result;
      else delete results[matchId];
      state.setDoc({ ...state.doc, results });
    },
    [state],
  );
  const endpoint = useCallback((matchId: string) => `/api/admin/tournaments/${encodeURIComponent(id)}/results/${encodeURIComponent(matchId)}`, [id]);
  const queue = useResultQueue(`pcf-admin:${id}`, endpoint, onSaved);

  const setTab = (t: Tab) => navigate(`/admin/t/${id}?tab=${t}`, true);

  if (!doc) {
    return (
      <>
        <AdminHeader email={email} />
        <Container className="py-8">{state.loading ? <Spinner /> : <Notice kind="error">{state.error ?? "Turnier nicht gefunden."}</Notice>}</Container>
      </>
    );
  }

  const shown = mergedResults(doc.results, queue);
  const personName = person ? doc.config.gruppen.flatMap((g) => g.spieler).find((p) => p.id === person)?.name : "";

  return (
    <>
      <AdminHeader email={email} />
      <main id="inhalt">
        <Container className="py-6">
          <a href="/admin" onClick={onLinkClick} className="no-print inline-flex min-h-touch items-center gap-1 font-semibold">
            <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden="true" /> Alle Turniere
          </a>
          <div className="mt-2 mb-6 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="type-hero break-words">{doc.name}</h1>
              <p className="mt-2 text-lg text-text-muted">{formatDate(doc.datum)}</p>
            </div>
            <span className="flex flex-wrap gap-2">
              <Badge kind={doc.status === "laufend" ? "live" : "default"}>{STATUS_LABEL[doc.status]}</Badge>
              {doc.entry?.enabled && <Badge kind="muted">Eingabe offen</Badge>}
              {doc.live?.enabled && <Badge kind="muted">Live an</Badge>}
            </span>
          </div>

          {state.stale && <Notice kind="warning" className="no-print mb-4">Keine Verbindung zum Server. Angezeigt wird der letzte Stand ({state.error}).</Notice>}
          {doc.runtime.planStale && hasPlan(doc.plan) && tab !== "plan" && (
            <Notice kind="warning" className="no-print mb-4" title="Neu planen">
              Teilnehmende oder Format haben sich nach dem letzten Planen geändert.{" "}
              <button type="button" className="font-semibold text-primary-dark underline" onClick={() => setTab("plan")}>
                Zum Spielplan
              </button>
            </Notice>
          )}
          {doc.runtime.planStale && hasPlan(doc.plan) && tab === "plan" && (
            <Notice kind="warning" className="no-print mb-4" title="Neu planen">
              Teilnehmende oder Format haben sich geändert. Plane neu, damit der Spielplan passt.
            </Notice>
          )}

          <Tabs label="Bereiche des Turniers" tabs={TABS} active={tab} onChange={setTab} />
          <div className="mt-6">
            {tab === "teilnehmende" && <ParticipantsTab state={state} doc={doc} email={email ?? "admin"} openImport={search.get("import") === "1"} />}
            {tab === "format" && <FormatTab state={state} doc={doc} />}
            {tab === "plan" && <PlanTab state={state} doc={doc} email={email ?? "admin"} />}
            {tab === "ergebnisse" && (
              <div className="space-y-4">
                <SyncStatus queue={queue} stale={state.stale} lastSync={state.lastSync} />
                {!doc.entry?.enabled && (
                  <p className="text-text-muted">
                    Tipp: Unter{" "}
                    <button type="button" className="font-semibold text-primary-dark underline" onClick={() => setTab("freigaben")}>
                      Freigaben
                    </button>{" "}
                    bekommt eine zweite Person einen Eingabe-Link mit PIN.
                  </p>
                )}
                <EntryBoard config={doc.config} plan={doc.plan} results={doc.results} queue={queue} />
              </div>
            )}
            {tab === "rangliste" && (
              <div className="space-y-4">
                <div className="no-print flex justify-end">
                  <Button onClick={() => window.print()}>Rangliste drucken</Button>
                </div>
                <RankingView
                  config={doc.config}
                  plan={doc.plan}
                  results={shown}
                  pinned={doc.runtime.rankingModePinned}
                  onPlayer={setPerson}
                  onPin={(gid, mode: RankingMode | null) => void state.save({ runtime: { ...doc.runtime, rankingModePinned: { ...doc.runtime.rankingModePinned, [gid]: mode } }, auditAction: "wertung", auditDetails: { gruppe: gid, mode } })}
                />
              </div>
            )}
            {tab === "freigaben" && <SharingTab state={state} doc={doc} />}
            {tab === "verlauf" && <HistoryTab doc={doc} />}
          </div>
        </Container>
      </main>
      <Footer />
      <Dialog open={!!person} title={personName ?? ""} onClose={() => setPerson(null)}>
        {person && <PersonSchedule config={doc.config} plan={doc.plan} results={shown} playerId={person} />}
      </Dialog>
    </>
  );
}
