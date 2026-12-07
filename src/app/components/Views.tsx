/** Spielplan, Rangliste, Spielplan einer Person und Suche: gemeinsam für Admin, Eingabe und Live-Ansicht. */
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import {
  computeRanking,
  playerSchedule,
  resultFor,
  searchPlayers,
  timeline,
  type Ergebnisse,
  type Match,
  type Plan,
  type RankingMode,
  type TurnierConfig,
} from "../../engine";
import { groupName, hhmm, namesOf, timeRange } from "../format";
import { Badge, Segmented } from "../ui";

type ScheduleMode = "zeit" | "gruppe" | "courts";

function Score({ results, m }: { results: Ergebnisse; m: Match }) {
  const r = resultFor(results, m);
  return r ? (
    <span className="font-semibold tabular whitespace-nowrap">
      {r.team1}:{r.team2}
    </span>
  ) : (
    <span className="text-text-muted">–:–</span>
  );
}

function PlayerLink({ id, names, onPlayer }: { id: string; names: Record<string, string>; onPlayer?: (id: string) => void }) {
  if (!onPlayer) return <>{names[id] ?? id}</>;
  return (
    <button type="button" onClick={() => onPlayer(id)} className="text-left text-primary-dark underline decoration-1 underline-offset-2 hover:no-underline">
      {names[id] ?? id}
    </button>
  );
}

function Team({ team, names, onPlayer }: { team: readonly string[]; names: Record<string, string>; onPlayer?: (id: string) => void }) {
  return (
    <span>
      <PlayerLink id={team[0]!} names={names} onPlayer={onPlayer} /> &amp; <PlayerLink id={team[1]!} names={names} onPlayer={onPlayer} />
    </span>
  );
}

export function ScheduleView({
  config,
  plan,
  results,
  currentSlotNr,
  onPlayer,
  changed,
}: {
  config: TurnierConfig;
  plan: Plan;
  results: Ergebnisse;
  currentSlotNr?: number | null;
  onPlayer?: (id: string) => void;
  /** match_ids, die sich in der letzten Neuplanung geändert haben */
  changed?: Set<string>;
}) {
  const [mode, setMode] = useState<ScheduleMode>("zeit");
  const names = useMemo(() => namesOf(config), [config]);
  const slots = useMemo(() => timeline(plan), [plan]);
  const courts = useMemo(() => [...new Set(slots.flatMap((s) => s.matches.map((m) => m.court)))].sort((a, b) => a - b), [slots]);

  if (slots.length === 0) return <p className="text-text-muted">Es gibt noch keinen Spielplan.</p>;

  return (
    <div className="space-y-4">
      <div className="no-print">
        <Segmented
          label="Ansicht"
          value={mode}
          onChange={setMode}
          options={[
            { id: "zeit", label: "Nach Zeit" },
            { id: "gruppe", label: "Nach Gruppe" },
            { id: "courts", label: "Courts" },
          ]}
        />
      </div>

      {mode === "zeit" && (
        <ol className="space-y-3">
          {slots.map((s) => (
            <li key={s.nr} className={`rounded-lg border p-4 ${s.nr === currentSlotNr ? "border-2 border-neutraldark bg-primary-tint" : "border-border bg-neutrallight"}`}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="type-h3">
                  Runde {s.nr} <span className="font-normal text-text-muted">· {timeRange(s.start, s.ende)} Uhr</span>
                </h3>
                <span className="flex flex-wrap gap-2">
                  {s.nr === currentSlotNr && <Badge kind="default">Jetzt</Badge>}
                  {s.rounds.map((r) => (
                    <Badge key={r.id} kind="muted">
                      {groupName(config, r.gruppeId)} · R{r.rundenNr}
                    </Badge>
                  ))}
                </span>
              </div>
              <ul className="divide-y divide-border">
                {s.matches.map((m) => (
                  <li key={m.match_id} className="grid grid-cols-[4.5rem_1fr_auto] gap-x-3 gap-y-1 py-2 sm:grid-cols-[5rem_1fr_auto_1fr]">
                    <span className="font-semibold">
                      Court {m.court}
                      {changed?.has(m.match_id) && (
                        <span className="mt-1 block">
                          <Badge>neu</Badge>
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 break-words">
                      <Team team={m.team1} names={names} onPlayer={onPlayer} />
                      <span className="block text-text-muted sm:hidden">
                        gegen <Team team={m.team2} names={names} onPlayer={onPlayer} />
                      </span>
                    </span>
                    <span className="text-right sm:text-center">
                      <Score results={results} m={m} />
                    </span>
                    <span className="hidden min-w-0 break-words text-right sm:block">
                      <Team team={m.team2} names={names} onPlayer={onPlayer} />
                    </span>
                  </li>
                ))}
              </ul>
              {s.freilos.length > 0 && (
                <p className="mt-2 text-text-muted">
                  <span className="font-semibold text-neutraldark">Pause:</span>{" "}
                  {s.freilos.map((p, i) => (
                    <span key={p}>
                      {i > 0 && ", "}
                      <PlayerLink id={p} names={names} onPlayer={onPlayer} />
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {mode === "gruppe" &&
        config.gruppen.map((g) => {
          const rounds = plan.groups[g.id]?.rounds ?? [];
          return (
            <section key={g.id} className="space-y-2">
              <h3 className="type-h3">{g.name}</h3>
              <div className="overflow-x-auto">
                <table className="pcf-table compact">
                  <thead>
                    <tr>
                      <th>Runde</th>
                      <th>Zeit</th>
                      <th>Court</th>
                      <th>Team 1</th>
                      <th className="num">Ergebnis</th>
                      <th>Team 2</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rounds.flatMap((r) =>
                      r.matches.map((m, i) => (
                        <tr key={m.match_id}>
                          <td>{i === 0 ? r.rundenNr : ""}</td>
                          <td className="whitespace-nowrap">{i === 0 ? hhmm(r.start) : ""}</td>
                          <td>{m.court}</td>
                          <td className="min-w-40">
                            <Team team={m.team1} names={names} onPlayer={onPlayer} />
                          </td>
                          <td className="num">
                            <Score results={results} m={m} />
                          </td>
                          <td className="min-w-40">
                            <Team team={m.team2} names={names} onPlayer={onPlayer} />
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}

      {mode === "courts" && (
        <div className="overflow-x-auto">
          <table className="pcf-table compact">
            <thead>
              <tr>
                <th>Runde</th>
                {courts.map((c) => (
                  <th key={c}>Court {c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slots.map((s) => (
                <tr key={s.nr} className={s.nr === currentSlotNr ? "outline-2 outline-neutraldark" : ""}>
                  <td className="whitespace-nowrap">
                    <span className="font-semibold">{s.nr}</span> <span className="text-text-muted">{hhmm(s.start)}</span>
                  </td>
                  {courts.map((c) => {
                    const m = s.matches.find((x) => x.court === c);
                    return (
                      <td key={c} className="min-w-44">
                        {m ? (
                          <>
                            <span className="text-text-muted">{groupName(config, m.gruppeId)}</span>
                            <br />
                            <Team team={m.team1} names={names} onPlayer={onPlayer} />
                            <br />
                            <Team team={m.team2} names={names} onPlayer={onPlayer} /> <Score results={results} m={m} />
                          </>
                        ) : (
                          <span className="text-text-muted">frei</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function RankingView({
  config,
  plan,
  results,
  pinned,
  onPin,
  onPlayer,
}: {
  config: TurnierConfig;
  plan: Plan;
  results: Ergebnisse;
  pinned?: Record<string, RankingMode | null>;
  onPin?: (gruppeId: string, mode: RankingMode | null) => void;
  onPlayer?: (id: string) => void;
}) {
  const names = useMemo(() => namesOf(config), [config]);
  return (
    <div className="space-y-8">
      {config.gruppen.map((g) => {
        const r = computeRanking(config, plan, results, g.id, pinned?.[g.id] ?? null);
        return (
          <section key={g.id} className="space-y-3 break-inside-avoid">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-h3">{g.name}</h3>
              {r.vorlaeufig ? <Badge kind="muted">vorläufig</Badge> : <Badge>Endstand</Badge>}
            </div>
            {r.modeReason && <p className="text-text-muted">{r.modeReason}</p>}
            {onPin && (
              <div className="no-print">
                <Segmented
                  label={`Wertung ${g.name}`}
                  value={(pinned?.[g.id] ?? "auto") as "auto" | RankingMode}
                  onChange={(v) => onPin(g.id, v === "auto" ? null : v)}
                  options={[
                    { id: "auto", label: "Automatisch" },
                    { id: "punkte", label: "Gesamtpunkte" },
                    { id: "quote", label: "Punktequote" },
                  ]}
                />
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="pcf-table compact">
                <thead>
                  <tr>
                    <th className="num">Platz</th>
                    <th>Name</th>
                    <th className="num">{r.mode === "punkte" ? "Punkte" : "Quote"}</th>
                    <th className="num">+/−</th>
                    <th className="num">
                      <abbr title="gespielte Matches" className="no-underline">
                        Sp.
                      </abbr>
                    </th>
                    <th className="num hidden sm:table-cell">Siege</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((row) => (
                    <tr key={row.playerId}>
                      <td className="num font-semibold">{row.rang}</td>
                      <td className="min-w-32">
                        <PlayerLink id={row.playerId} names={names} onPlayer={onPlayer} />
                        {row.entschiedenDurch && <span className="block text-text-muted">vorn durch {row.entschiedenDurch}</span>}
                      </td>
                      <td className="num font-semibold">{r.mode === "punkte" ? row.punkte_fuer : row.punktequote == null ? "–" : `${Math.round(row.punktequote * 1000) / 10} %`}</td>
                      <td className="num">{row.differenz > 0 ? `+${row.differenz}` : row.differenz}</td>
                      <td className="num">{row.rounds_played}</td>
                      <td className="num hidden sm:table-cell">{row.matches_won}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.ausserWertung.length > 0 && (
              <p className="text-text-muted">
                <span className="font-semibold text-neutraldark">Außer Wertung:</span> {r.ausserWertung.map((x) => `${x.name} (${x.reason})`).join(", ")}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function PersonSchedule({ config, plan, results, playerId }: { config: TurnierConfig; plan: Plan; results: Ergebnisse; playerId: string }) {
  const names = useMemo(() => namesOf(config), [config]);
  const entries = playerSchedule(plan, results, playerId);
  const group = config.gruppen.find((g) => g.spieler.some((p) => p.id === playerId));
  const total = entries.filter((e) => e.ergebnis).reduce((s, e) => s + e.ergebnis!.eigene, 0);
  if (entries.length === 0) return <p className="text-text-muted">Für diese Person gibt es keine Runden im Plan.</p>;
  return (
    <div className="space-y-3">
      <p className="text-text-muted">
        {group?.name} · {entries.filter((e) => e.status !== "pause").length} Matches · bisher {total} Punkte
      </p>
      <ol className="divide-y divide-border rounded-lg border border-border">
        {entries.map((e) => (
          <li key={`${e.gruppeId}-${e.rundenNr}`} className="grid grid-cols-[5.5rem_1fr_auto] gap-3 px-4 py-3">
            <span>
              <span className="font-semibold">Runde {e.slotNr}</span>
              <span className="block text-text-muted">{hhmm(e.start)} Uhr</span>
            </span>
            {e.status === "pause" ? (
              <span className="text-text-muted">Pause</span>
            ) : (
              <span className="min-w-0 break-words">
                <span className="font-semibold">Court {e.court}</span> mit {names[e.partner!]}
                <span className="block text-text-muted">gegen {e.gegner!.map((p) => names[p]).join(" & ")}</span>
              </span>
            )}
            <span className="text-right font-semibold tabular">{e.ergebnis ? `${e.ergebnis.eigene}:${e.ergebnis.gegner}` : ""}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PlayerSearch({ config, onSelect, label = "Person suchen" }: { config: TurnierConfig; onSelect: (id: string) => void; label?: string }) {
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchPlayers(config, q).slice(0, 8), [config, q]);
  return (
    <div className="relative">
      <label htmlFor="person-suche" className="mb-2 block font-semibold">
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
        <input
          id="person-suche"
          type="search"
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name eingeben"
          className="block min-h-touch w-full rounded-sm border border-field-border bg-white py-2 pr-3 pl-10 text-base"
        />
      </div>
      {q.trim() && (
        <ul className="mt-2 divide-y divide-border rounded-sm border border-border bg-white" aria-live="polite">
          {hits.length === 0 && <li className="px-4 py-3 text-text-muted">Niemand gefunden.</li>}
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="flex min-h-touch w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-primary-tint"
                onClick={() => {
                  onSelect(h.id);
                  setQ("");
                }}
              >
                <span className="font-semibold">{h.name}</span>
                <span className="text-text-muted">{groupName(config, h.gruppeId)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
