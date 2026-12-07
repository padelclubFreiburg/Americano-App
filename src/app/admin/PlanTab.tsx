/** Spielplan: erstellen, neu planen, verschieben, ansehen, drucken, exportieren. */
import { useMemo, useState } from "react";
import { CalendarClock, Download, Printer, RefreshCw } from "lucide-react";
import { defaultReplanFrom, denormalizeConfig, hasPlan, shiftSchedule, shortenMatches, validateConfig, type Plan, type TurnierConfig } from "../../engine";
import type { TournamentDoc } from "../../shared/api";
import { currentSlotIndex } from "../components/EntryBoard";
import { PersonSchedule, PlayerSearch, ScheduleView } from "../components/Views";
import { nowMinutesOn } from "../format";
import { Button, Card, Dialog, Field, Notice } from "../ui";
import { hasAnyResult, planOrReplan } from "./logic";
import type { AdminDocState } from "./useAdminDoc";

export function PlanTab({ state, doc, email }: { state: AdminDocState; doc: TournamentDoc; email: string }) {
  const [person, setPerson] = useState<string | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const planned = hasPlan(doc.plan);
  const started = hasAnyResult(doc.plan, doc.results);
  const v = useMemo(() => validateConfig(doc.config), [doc.config]);
  const changed = useMemo(() => new Set(Object.entries(doc.runtime.changeFlags ?? {}).filter(([, ver]) => ver === doc.runtime.planVersion).map(([id]) => id)), [doc.runtime]);
  const currentNr = currentSlotIndex(doc.plan, doc.results) + 1;
  const personName = person ? doc.config.gruppen.flatMap((g) => g.spieler).find((p) => p.id === person)?.name : "";

  async function plan() {
    if (planned && !started && !confirm("Den Spielplan komplett neu erstellen? Noch gibt es keine Ergebnisse.")) return;
    const out = planOrReplan(doc.config, doc.plan, doc.results, doc.runtime, email, planned ? "Neu geplant" : "Plan erstellt", nowMinutesOn(doc.datum));
    const saved = await state.save({ plan: out.plan, runtime: out.runtime, auditAction: planned ? "neu-geplant" : "plan-erstellt", auditDetails: { geaenderteRunden: out.changedRounds } });
    if (saved) setLines(out.fresh ? [planned ? "Der Spielplan wurde neu erstellt." : "Der Spielplan steht."] : out.lines.length ? out.lines : ["Keine Änderungen an den kommenden Runden."]);
  }

  function exportJson() {
    const data = { format: "pcf-americano", exportiertAm: new Date().toISOString(), config: denormalizeConfig(doc.config), plan: doc.plan, results: doc.results };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `turnier-${doc.datum}-${doc.name.replace(/[^a-z0-9äöüß]+/gi, "-").toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-6">
      <Card className="no-print">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="type-h3">{planned ? `Spielplan (Version ${doc.runtime.planVersion || 1})` : "Noch kein Spielplan"}</h2>
            <p className="text-text-muted">
              {!planned
                ? "Erstell den Plan, wenn Teilnehmende und Format stehen. Danach kannst du jederzeit neu planen."
                : started
                  ? "Neu planen behält gespielte Runden und Runden, die laut Uhr schon begonnen haben. Nur die kommenden werden neu gepaart."
                  : "Noch keine Ergebnisse: Neu planen erstellt den Plan komplett neu."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={v.errors.length > 0 || state.saving} onClick={() => void plan()}>
              <RefreshCw className="size-5" strokeWidth={1.75} aria-hidden="true" />
              {planned ? "Neu planen" : "Plan erstellen"}
            </Button>
            {planned && (
              <Button onClick={() => setShiftOpen(true)}>
                <CalendarClock className="size-5" strokeWidth={1.75} aria-hidden="true" /> Zeitplan verschieben
              </Button>
            )}
          </div>
        </div>
        {v.errors.length > 0 && (
          <div className="mt-4 space-y-2">
            {v.errors.map((e, i) => (
              <Notice key={i} kind="error">
                {e.message}
              </Notice>
            ))}
          </div>
        )}
        {lines && (
          <Notice kind="success" className="mt-4" title="Gespeichert">
            {lines.length > 8 ? `${lines.slice(0, 8).join("; ")} … (${lines.length} Änderungen)` : lines.join("; ")}
          </Notice>
        )}
        {state.saveError && <Notice kind="error" className="mt-4">{state.saveError}</Notice>}
      </Card>

      {planned && (
        <>
          <div className="no-print flex flex-wrap items-end justify-between gap-4">
            <div className="w-full max-w-md">
              <PlayerSearch config={doc.config} onSelect={setPerson} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => window.print()}>
                <Printer className="size-5" strokeWidth={1.75} aria-hidden="true" /> Drucken
              </Button>
              <Button onClick={exportJson}>
                <Download className="size-5" strokeWidth={1.75} aria-hidden="true" /> Exportieren
              </Button>
            </div>
          </div>
          <ScheduleView config={doc.config} plan={doc.plan} results={doc.results} currentSlotNr={started ? currentNr : null} onPlayer={setPerson} changed={changed} />
        </>
      )}

      <Dialog open={!!person} title={personName ?? ""} onClose={() => setPerson(null)}>
        {person && <PersonSchedule config={doc.config} plan={doc.plan} results={doc.results} playerId={person} />}
      </Dialog>
      <ShiftDialog open={shiftOpen} onClose={() => setShiftOpen(false)} doc={doc} state={state} email={email} />
    </div>
  );
}

function ShiftDialog({ open, onClose, doc, state, email }: { open: boolean; onClose: () => void; doc: TournamentDoc; state: AdminDocState; email: string }) {
  const [offset, setOffset] = useState("10");
  const [shorten, setShorten] = useState(String(Math.max(5, doc.config.zeit.matchdauer_min - 2)));
  const nowMin = nowMinutesOn(doc.datum);
  const from = useMemo(() => {
    const f: Record<string, number> = {};
    for (const g of doc.config.gruppen) if (doc.plan.groups[g.id]) f[g.id] = defaultReplanFrom(doc.plan, doc.results, g.id, nowMin);
    return f;
  }, [doc, nowMin]);
  const off = Number(offset);
  const preview = useMemo(() => (open && Number.isInteger(off) && off !== 0 ? shiftSchedule(doc.config, doc.plan, off, from) : null), [open, off, doc, from]);
  const sh = Number(shorten);

  async function apply(config: TurnierConfig, plan: Plan, action: string, details: unknown) {
    const rt = { ...doc.runtime, planVersion: (doc.runtime.planVersion || 1) + 1, planStale: false };
    rt.replanHistory = [...(rt.replanHistory ?? []), { at: new Date().toISOString(), by: email, planVersion: rt.planVersion, changedRounds: 0, reason: action }];
    const ok = await state.save({ config, plan, runtime: rt, auditAction: action, auditDetails: details });
    if (ok) onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} title="Zeitplan verschieben">
      <div className="space-y-4">
        <p className="text-text-muted">Verschiebt alle Runden, die noch nicht begonnen haben. Gespielte Runden bleiben, wie sie sind.</p>
        <Field label="Um wie viele Minuten?" help="Negativ = früher" inputMode="numeric" value={offset} onChange={(e) => setOffset(e.target.value)} error={offset !== "" && !Number.isInteger(off) ? "Gib eine ganze Zahl ein." : null} />
        {preview && (
          <>
            {preview.ok && !preview.conflicts.overrunsEnde && <Notice kind="success" title="Passt">Alle Runden bleiben erhalten.</Notice>}
            {preview.conflicts.overrunsEnde && <Notice kind="warning">Das Turnier endet dann später ({String(Math.floor(preview.config.zeit.ende / 60)).padStart(2, "0")}:{String(preview.config.zeit.ende % 60).padStart(2, "0")} Uhr).</Notice>}
            {preview.conflicts.roundsDropped > 0 && <Notice kind="warning">{preview.conflicts.roundsDropped} Runde(n) fallen weg.</Notice>}
            <Button variant="primary" disabled={state.saving} onClick={() => void apply(preview.config, preview.plan, "zeitplan-verschoben", { minuten: off })}>
              Um {off} Minuten verschieben
            </Button>
          </>
        )}
        <hr className="border-border" />
        <p className="text-text-muted">Oder die restlichen Matches verkürzen, damit der Plan in die Zeit passt:</p>
        <Field label="Neue Matchdauer (Minuten)" inputMode="numeric" value={shorten} onChange={(e) => setShorten(e.target.value)} />
        <Button
          disabled={!Number.isInteger(sh) || sh < 3 || state.saving}
          onClick={() => {
            const r = shortenMatches(doc.config, doc.plan, sh, from);
            void apply(r.config, r.plan, "matches-verkuerzt", { minuten: sh });
          }}
        >
          Restliche Matches auf {Number.isInteger(sh) ? sh : "…"} Minuten verkürzen
        </Button>
      </div>
    </Dialog>
  );
}
