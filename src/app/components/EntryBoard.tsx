/**
 * Ergebniseingabe (vor Ort und im Admin): Runde für Runde, ein Match je Card mit großen
 * Zahlenfeldern. Jedes Match wird einzeln gespeichert, damit nichts verloren geht, wenn das Netz
 * wackelt. Plausibilitätswarnungen vor dem Speichern, Konflikte werden angezeigt.
 */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, CloudOff, Check, Clock, RotateCcw } from "lucide-react";
import { playersOfMatch, plausibilityWarnings, resultFor, timeline, type Ergebnis, type Ergebnisse, type Match, type Plan, type TurnierConfig } from "../../engine";
import { groupName, namesOf, timeRange } from "../format";
import type { ResultQueue } from "../sync";
import { Badge, Button, Notice } from "../ui";

export function mergedResults(results: Ergebnisse, queue: ResultQueue): Ergebnisse {
  const out: Ergebnisse = { ...results };
  for (const p of queue.pending) {
    if (p.team1 === null || p.team2 === null) delete out[p.matchId];
    else out[p.matchId] = { team1: p.team1, team2: p.team2, players: p.players, version: results[p.matchId]?.version ?? 0, updatedAt: p.queuedAt, updatedBy: "dieses Gerät" };
  }
  return out;
}

/** Index des ersten Slots mit fehlendem Ergebnis (sonst der letzte) */
export function currentSlotIndex(plan: Plan, results: Ergebnisse): number {
  const slots = timeline(plan);
  const i = slots.findIndex((s) => s.matches.some((m) => !resultFor(results, m)));
  return i === -1 ? Math.max(0, slots.length - 1) : i;
}

export function SyncStatus({ queue, stale, lastSync, onDark = false }: { queue: ResultQueue; stale: boolean; lastSync: Date | null; onDark?: boolean }) {
  const n = queue.pending.length;
  if (queue.offline || stale) {
    return (
      <p className="flex items-center gap-2 font-semibold" role="status">
        <CloudOff className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        Offline{n > 0 ? ` – ${n} Ergebnis${n === 1 ? "" : "se"} warten im Gerät` : ", angezeigt wird der letzte Stand"}
      </p>
    );
  }
  if (n > 0) {
    return (
      <p className="flex items-center gap-2" role="status">
        <Clock className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        Speichere {n} Ergebnis{n === 1 ? "" : "se"} …
      </p>
    );
  }
  return (
    <p className={`flex items-center gap-2 ${onDark ? "text-border" : "text-text-muted"}`} role="status">
      <Check className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      Alles gespeichert{lastSync ? `, Stand ${lastSync.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr` : ""}
    </p>
  );
}

interface BoardProps {
  config: TurnierConfig;
  plan: Plan;
  /** Stand vom Server */
  results: Ergebnisse;
  queue: ResultQueue;
}

export function EntryBoard({ config, plan, results, queue }: BoardProps) {
  const names = useMemo(() => namesOf(config), [config]);
  const shown = useMemo(() => mergedResults(results, queue), [results, queue]);
  const slots = useMemo(() => timeline(plan), [plan]);
  const current = currentSlotIndex(plan, shown);
  const [selected, setSelected] = useState<number | null>(null);
  const idx = Math.min(selected ?? current, Math.max(0, slots.length - 1));
  const slot = slots[idx];

  // Folgt der aktuellen Runde, solange die Person nicht selbst geblättert hat
  useEffect(() => {
    if (selected !== null && selected === current) setSelected(null);
  }, [current, selected]);

  const missingBefore = slots.slice(0, current).filter((s) => s.matches.some((m) => !resultFor(shown, m)));

  if (!slot) return <Notice kind="info">Es gibt noch keinen Spielplan.</Notice>;

  const pendingIds = new Set(queue.pending.map((p) => p.matchId));
  const allDone = slots.every((s) => s.matches.every((m) => resultFor(shown, m)));

  return (
    <div className="space-y-4">
      {queue.conflicts.map((c) => {
        const m = slots.flatMap((s) => s.matches).find((x) => x.match_id === c.matchId);
        return (
          <Notice key={c.matchId} kind="warning" title="Konflikt">
            {m ? `${groupName(config, m.gruppeId)}, Runde ${m.rundenNr}, Court ${m.court}: ` : ""}
            {c.message}{" "}
            {c.current && `Gespeichert ist ${c.current.team1}:${c.current.team2} (${c.current.updatedBy}). `}
            {c.mine.team1 !== null && `Dein Wert: ${c.mine.team1}:${c.mine.team2}.`}
            <span className="mt-3 flex flex-wrap gap-2">
              {c.kind === "version" && (
                <Button variant="primary" onClick={() => queue.resolve(c.matchId, "mine")}>
                  Meinen Wert speichern
                </Button>
              )}
              <Button onClick={() => queue.resolve(c.matchId, "theirs")}>{c.current ? "Gespeicherten Wert behalten" : "Verwerfen"}</Button>
            </span>
          </Notice>
        );
      })}

      {missingBefore.length > 0 && selected === null && (
        <Notice kind="warning" title="Offen">
          In {missingBefore.map((s) => `Runde ${s.nr}`).join(", ")} fehlt noch ein Ergebnis.{" "}
          <button type="button" className="font-semibold text-primary-dark underline" onClick={() => setSelected(slots.indexOf(missingBefore[0]!))}>
            Zu Runde {missingBefore[0]!.nr}
          </button>
        </Notice>
      )}

      {allDone && <Notice kind="success">Alle Ergebnisse sind eingetragen.</Notice>}

      <div className="flex items-center justify-between gap-2">
        <Button aria-label="Vorherige Runde" disabled={idx === 0} onClick={() => setSelected(idx - 1)} className="px-3">
          <ChevronLeft className="size-6" strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="min-w-0 text-center">
          <p className="type-big-number text-4xl">Runde {slot.nr}</p>
          <p className="text-text-muted">
            {timeRange(slot.start, slot.ende)} Uhr · {slot.rounds.map((r) => groupName(config, r.gruppeId)).join(", ")}
          </p>
          {idx !== current && (
            <button type="button" onClick={() => setSelected(null)} className="mt-1 inline-flex min-h-touch items-center gap-1 font-semibold text-primary-dark underline">
              <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden="true" /> Zur aktuellen Runde {slots[current]?.nr}
            </button>
          )}
        </div>
        <Button aria-label="Nächste Runde" disabled={idx >= slots.length - 1} onClick={() => setSelected(idx + 1)} className="px-3">
          <ChevronRight className="size-6" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {slot.matches.map((m) => (
          <MatchCard key={m.match_id} config={config} match={m} names={names} result={resultFor(shown, m)} serverResult={resultFor(results, m)} allResults={shown} pending={pendingIds.has(m.match_id)} queue={queue} />
        ))}
      </div>

      {slot.freilos.length > 0 && (
        <p className="text-text-muted">
          <span className="font-semibold text-neutraldark">Pause:</span> {slot.freilos.map((p) => names[p] ?? p).join(", ")}
        </p>
      )}
    </div>
  );
}

function MatchCard({
  config,
  match,
  names,
  result,
  serverResult,
  allResults,
  pending,
  queue,
}: {
  config: TurnierConfig;
  match: Match;
  names: Record<string, string>;
  result: Ergebnis | null;
  serverResult: Ergebnis | null;
  allResults: Ergebnisse;
  pending: boolean;
  queue: ResultQueue;
}) {
  const [a, setA] = useState(result ? String(result.team1) : "");
  const [b, setB] = useState(result ? String(result.team2) : "");
  const [dirty, setDirty] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) {
      setA(result ? String(result.team1) : "");
      setB(result ? String(result.team2) : "");
    }
  }, [result?.team1, result?.team2, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const parse = (v: string) => (v.trim() === "" ? NaN : Number(v));
  const valA = parse(a);
  const valB = parse(b);

  function save(force = false) {
    setError(null);
    if (!Number.isInteger(valA) || !Number.isInteger(valB) || valA < 0 || valB < 0) {
      setError("Trag für beide Teams eine ganze Zahl ab 0 ein.");
      return;
    }
    const others = { ...allResults };
    delete others[match.match_id];
    const w = force ? [] : plausibilityWarnings(config, others, valA, valB);
    if (w.length) {
      setWarnings(w);
      return;
    }
    setWarnings([]);
    setDirty(false);
    queue.submit(match.match_id, { team1: valA, team2: valB, players: playersOfMatch(match), baseVersion: serverResult?.version ?? 0 });
  }

  function clear() {
    if (!confirm("Ergebnis dieses Matches löschen?")) return;
    setDirty(false);
    setWarnings([]);
    queue.submit(match.match_id, { team1: null, team2: null, players: playersOfMatch(match), baseVersion: serverResult?.version ?? 0 });
  }

  const unchanged = result && String(result.team1) === a && String(result.team2) === b;
  const inputCls = (err: boolean) =>
    `type-big-number h-20 w-full min-w-0 rounded-sm border bg-white text-center text-5xl tabular ${err ? "border-2 border-danger" : "border-field-border"}`;
  const idA = `${match.match_id}-a`;
  const idB = `${match.match_id}-b`;

  return (
    <article className="rounded-lg border border-border bg-neutrallight p-4" aria-label={`Court ${match.court}`}>
      <header className="mb-3 flex items-center justify-between gap-2">
        <h3 className="type-h3">Court {match.court}</h3>
        <span className="flex items-center gap-2">
          <Badge kind="muted">{groupName(config, match.gruppeId)}</Badge>
          {pending ? <Badge>wartet</Badge> : result ? <Badge>gespeichert</Badge> : null}
        </span>
      </header>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <div className="min-w-0">
          <label htmlFor={idA} className="mb-2 block min-h-12 font-semibold break-words">
            {names[match.team1[0]]} &amp; {names[match.team1[1]]}
          </label>
          <input
            id={idA}
            inputMode="numeric"
            pattern="[0-9]*"
            type="number"
            min={0}
            value={a}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setA(e.target.value);
              setDirty(true);
              setWarnings([]);
            }}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className={inputCls(!!error && !Number.isInteger(valA))}
          />
        </div>
        <span className="type-big-number pb-5 text-4xl" aria-hidden="true">
          :
        </span>
        <div className="min-w-0">
          <label htmlFor={idB} className="mb-2 block min-h-12 text-right font-semibold break-words">
            {names[match.team2[0]]} &amp; {names[match.team2[1]]}
          </label>
          <input
            id={idB}
            inputMode="numeric"
            pattern="[0-9]*"
            type="number"
            min={0}
            value={b}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setB(e.target.value);
              setDirty(true);
              setWarnings([]);
            }}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className={inputCls(!!error && !Number.isInteger(valB))}
          />
        </div>
      </div>
      {error && <p className="mt-2 text-danger">Fehler: {error}</p>}
      {warnings.length > 0 && (
        <div className="mt-3">
          <Notice kind="warning" title="Bitte prüfen">
            {warnings.join(" ")}
          </Notice>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => save(true)}>
              Trotzdem speichern
            </Button>
            <Button onClick={() => setWarnings([])}>Korrigieren</Button>
          </div>
        </div>
      )}
      {warnings.length === 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" className="grow" disabled={!!unchanged && !dirty} onClick={() => save()}>
            {result ? "Ergebnis ändern" : "Ergebnis speichern"}
          </Button>
          {result && !pending && (
            <Button variant="quiet" onClick={clear}>
              Löschen
            </Button>
          )}
        </div>
      )}
      {serverResult && serverResult.version > 1 && <p className="mt-2 text-text-muted">Korrigiert ({serverResult.version - 1}×)</p>}
    </article>
  );
}
