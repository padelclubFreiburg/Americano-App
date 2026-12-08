/**
 * Öffentliche Live-Ansicht: /live/:token (nur wenn der Admin sie freigeschaltet hat).
 * Jetzt und als Nächstes, Spielplan, Rangliste, „Mein Spielplan“. Nur lesen, nur Namen.
 */
import { useCallback, useMemo, useState } from "react";
import { timeline } from "../../engine";
import type { SharedDoc } from "../../shared/api";
import { api } from "../api";
import { currentSlotIndex } from "../components/EntryBoard";
import { Container, DarkHeader, Footer } from "../components/Layout";
import { PersonSchedule, PlayerSearch, RankingView, ScheduleView } from "../components/Views";
import { formatDate, groupName, namesOf, teamLabel, timeRange } from "../format";
import { usePolledDoc } from "../sync";
import { Badge, Dialog, Notice, Spinner, Tabs } from "../ui";

type LiveResponse = { ok: true; tournament: SharedDoc } | { ok: true; unchanged: true };
type Tab = "jetzt" | "plan" | "rangliste";

export function LivePage({ token }: { token: string }) {
  const fetcher = useCallback(async (rev: number | null) => {
    const res = await api<LiveResponse>(`/api/live/${encodeURIComponent(token)}${rev != null ? `?rev=${rev}` : ""}`);
    return "tournament" in res ? res.tournament : null;
  }, [token]);
  const polled = usePolledDoc<SharedDoc>(fetcher, null, 15000);
  const [tab, setTab] = useState<Tab>("jetzt");
  const [person, setPerson] = useState<string | null>(null);
  const doc = polled.doc;
  const names = useMemo(() => (doc ? namesOf(doc.config) : {}), [doc]);

  if (!doc) {
    return (
      <>
        <DarkHeader title="Live" />
        <main id="inhalt">
          <Container className="py-6">{polled.loading ? <Spinner /> : <Notice kind="info">{polled.error ?? "Diese Live-Ansicht ist gerade nicht verfügbar."}</Notice>}</Container>
        </main>
        <Footer />
      </>
    );
  }

  const slots = timeline(doc.plan);
  const ci = currentSlotIndex(doc.plan, doc.results);
  const finished = doc.status === "abgeschlossen";
  const now = slots[ci];
  const next = slots[ci + 1];
  const personName = person ? names[person] : "";

  return (
    <>
      <DarkHeader title={doc.name} subtitle={formatDate(doc.datum)}>
        <span className="flex flex-wrap items-center gap-2">
          {!finished && doc.status === "laufend" && <Badge kind="live">Live</Badge>}
          {polled.stale && <span className="text-border">Keine Verbindung, letzter Stand</span>}
        </span>
      </DarkHeader>
      <main id="inhalt">
        <Container className="py-6">
          <Tabs
            label="Bereiche"
            active={tab}
            onChange={setTab}
            tabs={[
              { id: "jetzt", label: finished ? "Ergebnis" : "Jetzt" },
              { id: "plan", label: "Spielplan" },
              { id: "rangliste", label: "Rangliste" },
            ]}
          />
          <div className="mt-6 space-y-6">
            {tab === "jetzt" && (
              <>
                <PlayerSearch config={doc.config} onSelect={setPerson} label="Mein Spielplan" />
                {finished ? (
                  <RankingView config={doc.config} plan={doc.plan} results={doc.results} pinned={doc.runtime.rankingModePinned} onPlayer={setPerson} />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {[
                      { s: now, label: "Jetzt" },
                      { s: next, label: "Als Nächstes" },
                    ].map(({ s, label }) =>
                      s ? (
                        <section key={label} className="rounded-lg border border-border bg-neutrallight p-4 sm:p-6">
                          <p className="font-semibold text-text-muted">{label}</p>
                          <h2 className="type-big-number text-4xl">Runde {s.nr}</h2>
                          <p className="text-text-muted">
                            {timeRange(s.start, s.ende)} Uhr · {s.rounds.map((r) => groupName(doc.config, r.gruppeId)).join(", ")}
                          </p>
                          <ul className="mt-3 divide-y divide-border">
                            {s.matches.map((m) => (
                              <li key={m.match_id} className="py-2">
                                <span className="font-semibold">Court {m.court}:</span> {teamLabel(names, m.team1)} <span className="text-text-muted">gegen</span> {teamLabel(names, m.team2)}
                              </li>
                            ))}
                          </ul>
                          {s.freilos.length > 0 && <p className="mt-2 text-text-muted">Pause: {s.freilos.map((p) => names[p]).join(", ")}</p>}
                        </section>
                      ) : null,
                    )}
                  </div>
                )}
              </>
            )}
            {tab === "plan" && <ScheduleView config={doc.config} plan={doc.plan} results={doc.results} currentSlotNr={finished ? null : ci + 1} onPlayer={setPerson} />}
            {tab === "rangliste" && <RankingView config={doc.config} plan={doc.plan} results={doc.results} pinned={doc.runtime.rankingModePinned} onPlayer={setPerson} />}
          </div>
        </Container>
      </main>
      <Footer />
      <Dialog open={!!person} title={personName ?? ""} onClose={() => setPerson(null)}>
        {person && <PersonSchedule config={doc.config} plan={doc.plan} results={doc.results} playerId={person} />}
      </Dialog>
    </>
  );
}
