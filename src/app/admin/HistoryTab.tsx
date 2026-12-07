/** Verlauf: jede Ergebniseingabe und -korrektur sowie Admin-Aktionen (wer, wann, was). */
import { useEffect, useState } from "react";
import type { HistoryEntry, TournamentDoc } from "../../shared/api";
import { api, errorText } from "../api";
import { formatDateTime, groupName } from "../format";
import { Button, Notice, Spinner } from "../ui";
import { navigate } from "../router";

const ACTION_TEXT: Record<string, string> = {
  angelegt: "Turnier angelegt",
  format: "Format geändert",
  import: "Anmeldungen übernommen",
  abgleich: "Mit Anmeldungen abgeglichen",
  "plan-erstellt": "Plan erstellt",
  "neu-geplant": "Neu geplant",
  "zeitplan-verschoben": "Zeitplan verschoben",
  "matches-verkuerzt": "Matches verkürzt",
  "gruppen-neu-verteilt": "Gruppen neu verteilt",
  "person-bearbeitet": "Person bearbeitet",
  "person-faellt-aus": "Person fällt aus",
  "person-zurueck": "Person spielt wieder mit",
  "person-entfernt": "Person entfernt",
  "person-hinzugefuegt": "Person hinzugefügt",
  schnellerfassung: "Schnellerfassung",
  eingabe: "Eingabe-Freigabe geändert",
  live: "Live-Ansicht geändert",
  wertung: "Wertung geändert",
};

export function HistoryTab({ doc }: { doc: TournamentDoc }) {
  const [data, setData] = useState<{ results: HistoryEntry[]; audit: { action: string; actor: string; details: unknown; createdAt: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    api<{ results: HistoryEntry[]; audit: { action: string; actor: string; details: unknown; createdAt: string }[] }>(`/api/admin/tournaments/${doc.id}/history`)
      .then(setData)
      .catch((err) => setError(errorText(err)));
  }, [doc.id, doc.revision]);

  const matchText = (id: string) => {
    const m = /^(.+)_r(\d+)_c(\d+)$/.exec(id);
    return m ? `${groupName(doc.config, m[1]!)}, Runde ${m[2]}, Court ${m[3]}` : id;
  };

  return (
    <div className="space-y-8">
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <section>
            <h2 className="type-h3 mb-3">Ergebnisse</h2>
            {data.results.length === 0 ? (
              <p className="text-text-muted">Noch keine Eingaben.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="pcf-table compact">
                  <thead>
                    <tr>
                      <th>Zeit</th>
                      <th>Match</th>
                      <th className="num">Ergebnis</th>
                      <th>Von</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.results.map((h, i) => (
                      <tr key={i}>
                        <td className="whitespace-nowrap">{formatDateTime(h.createdAt)}</td>
                        <td>{matchText(h.matchId)}</td>
                        <td className="num">{h.team1 === null ? "gelöscht" : `${h.team1}:${h.team2}`}{h.version > 1 && h.team1 !== null ? " (Korrektur)" : ""}</td>
                        <td>{h.actor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section>
            <h2 className="type-h3 mb-3">Änderungen</h2>
            <ul className="divide-y divide-border">
              {data.audit.map((a, i) => (
                <li key={i} className="py-2">
                  <span className="font-semibold">{ACTION_TEXT[a.action] ?? a.action}</span> <span className="text-text-muted">· {formatDateTime(a.createdAt)} · {a.actor}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <section className="rounded-lg border border-border border-l-4 border-l-danger bg-white p-4 sm:p-6">
        <h2 className="type-h3">Turnier löschen</h2>
        <p className="mt-1 text-text-muted">Löscht das Turnier mit allen Namen, Ergebnissen und dem Verlauf endgültig. Ohne Löschen geschieht das automatisch 5 Jahre nach dem Turniertag.</p>
        <Button
          className="mt-3"
          disabled={deleting}
          onClick={async () => {
            if (!confirm(`„${doc.name}“ endgültig löschen?`)) return;
            setDeleting(true);
            try {
              await api(`/api/admin/tournaments/${doc.id}`, { method: "DELETE", body: {} });
              navigate("/admin");
            } catch (err) {
              setError(errorText(err));
              setDeleting(false);
            }
          }}
        >
          Turnier löschen
        </Button>
      </section>
    </div>
  );
}
