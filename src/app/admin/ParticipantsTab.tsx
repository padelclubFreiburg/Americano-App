/**
 * Teilnehmende: Anmeldungen aus dem Event übernehmen und abgleichen, Gruppen nach Level,
 * Personen bearbeiten, Ausfälle am Turniertag eintragen.
 */
import { useEffect, useMemo, useState } from "react";
import { Download, Pencil, RefreshCw, UserPlus, ListPlus, Shuffle } from "lucide-react";
import { genderCounts, hasPlan, levelSpan, parseQuickEntry, toHHMM, toMin, type Geschlecht, type Spieler, type TurnierConfig } from "../../engine";
import type { TournamentDoc } from "../../shared/api";
import type { EventInfo, Participant } from "../../shared/events";
import { api, errorText } from "../api";
import { GESCHLECHT_LABEL, fmtLevel, nowMinutesOn } from "../format";
import { Badge, Button, Card, Checkbox, Dialog, Field, Notice, SelectField, Spinner } from "../ui";
import {
  STATUS_TEXT,
  addPlayers,
  applySync,
  closestGroup,
  diffWithEvent,
  hasAnyResult,
  hasPlayed,
  importParticipants,
  nextReplanStart,
  participantName,
  planOrReplan,
  removePlayer,
  resuggestGroups,
  updatePlayer,
} from "./logic";
import type { AdminDocState } from "./useAdminDoc";

export function ParticipantsTab({ state, doc, email, openImport }: { state: AdminDocState; doc: TournamentDoc; email: string; openImport: boolean }) {
  const [importOpen, setImportOpen] = useState(openImport);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [quick, setQuick] = useState(false);
  const [summary, setSummary] = useState<string[] | null>(null);
  const started = hasAnyResult(doc.plan, doc.results);
  const planned = hasPlan(doc.plan);
  const total = doc.config.gruppen.reduce((s, g) => s + g.spieler.length, 0);
  const imported = doc.config.gruppen.some((g) => g.spieler.some((p) => p.registrationId));

  /** Konfiguration speichern; gibt es einen Plan, gleich neu planen (vor dem Start komplett). */
  async function commit(config: TurnierConfig, reason: string, auditAction: string, auditDetails?: unknown) {
    if (!planned) {
      await state.saveConfig(config, auditAction, auditDetails);
      return;
    }
    const out = planOrReplan(config, doc.plan, doc.results, doc.runtime, email, reason, nowMinutesOn(doc.datum));
    const saved = await state.save({ config, plan: out.plan, runtime: out.runtime, auditAction, auditDetails: { ...(auditDetails as object), neuGeplant: out.changedRounds } });
    if (saved) setSummary(out.fresh ? ["Der Spielplan wurde neu erstellt (noch keine Ergebnisse)."] : out.lines.length ? out.lines : ["Keine Änderungen an den kommenden Runden."]);
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="type-h3">Anmeldungen</h2>
            <p className="text-text-muted">
              {doc.eventId
                ? `Verknüpft mit dem Event „${doc.eventId}“. Gleiche vor dem Turnier ab, wer kurzfristig ab- oder nachgerückt ist.`
                : "Übernimm die bestätigten Personen direkt aus den Event-Anmeldungen, statt sie abzutippen."}
            </p>
          </div>
          <Button variant="primary" onClick={() => setImportOpen(true)}>
            {imported ? <RefreshCw className="size-5" strokeWidth={1.75} aria-hidden="true" /> : <Download className="size-5" strokeWidth={1.75} aria-hidden="true" />}
            {imported ? "Mit Anmeldungen abgleichen" : "Anmeldungen übernehmen"}
          </Button>
        </div>
      </Card>

      {summary && (
        <Notice kind="success" title="Gespeichert">
          {summary.length > 6 ? `${summary.slice(0, 6).join("; ")} … (${summary.length} Änderungen)` : summary.join("; ")}
          <button type="button" className="ml-2 font-semibold text-primary-dark underline" onClick={() => setSummary(null)}>
            Ausblenden
          </button>
        </Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-h2">
          {total} {total === 1 ? "Person" : "Personen"} in {doc.config.gruppen.length} {doc.config.gruppen.length === 1 ? "Gruppe" : "Gruppen"}
        </h2>
        <div className="flex flex-wrap gap-2">
          {!started && doc.config.gruppen.length > 1 && total > 0 && (
            <Button
              onClick={() => {
                if (confirm("Alle Personen nach Level neu auf die Gruppen verteilen? Deine Handanpassungen gehen verloren.")) void commit(resuggestGroups(doc.config), "Gruppen nach Level neu verteilt", "gruppen-neu-verteilt");
              }}
            >
              <Shuffle className="size-5" strokeWidth={1.75} aria-hidden="true" /> Nach Level verteilen
            </Button>
          )}
          <Button onClick={() => setQuick(true)} disabled={doc.config.gruppen.length === 0}>
            <ListPlus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Schnellerfassung
          </Button>
          <Button onClick={() => setAdding(true)} disabled={doc.config.gruppen.length === 0}>
            <UserPlus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Person hinzufügen
          </Button>
        </div>
      </div>

      {doc.config.gruppen.length === 0 && <Notice kind="info">Leg unter „Format“ zuerst Gruppen an.</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        {doc.config.gruppen.map((g) => {
          const active = g.spieler.filter((p) => p.bis == null);
          const gc = genderCounts(active);
          const span = levelSpan(active);
          return (
            <Card key={g.id} as="section">
              <h3 className="type-h3">{g.name}</h3>
              <p className="text-text-muted">
                {active.length} aktiv · {gc.w} w, {gc.m} m{gc.d ? `, ${gc.d} d` : ""}
                {gc.unbekannt ? `, ${gc.unbekannt} ohne Angabe` : ""}
                {span ? ` · Level ${fmtLevel(span.min)}–${fmtLevel(span.max)} (Ø ${fmtLevel(span.avg)})` : ""}
              </p>
              <ul className="mt-3 divide-y divide-border border-t border-border">
                {g.spieler
                  .slice()
                  .sort((a, b) => (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name, "de"))
                  .map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="min-w-0">
                        <span className={`font-semibold ${p.bis != null ? "text-text-muted line-through" : ""}`}>{p.name}</span>
                        <span className="block text-text-muted">
                          {p.level != null ? `Level ${fmtLevel(p.level)}` : "ohne Level"}
                          {p.geschlecht ? ` · ${GESCHLECHT_LABEL[p.geschlecht]}` : ""}
                          {p.ab != null ? ` · ab ${toHHMM(p.ab)}` : ""}
                          {p.bis != null ? ` · bis ${toHHMM(p.bis)}` : ""}
                          {!p.registrationId ? " · von Hand" : ""}
                        </span>
                      </span>
                      <button type="button" className="inline-flex size-touch shrink-0 items-center justify-center rounded-sm hover:bg-primary-tint" aria-label={`${p.name} bearbeiten`} onClick={() => setEditing(p.id)}>
                        <Pencil className="size-5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
              </ul>
            </Card>
          );
        })}
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} doc={doc} started={started} commit={commit} state={state} />
      <PlayerDialog key={editing ?? "none"} playerId={editing} onClose={() => setEditing(null)} doc={doc} started={started} commit={commit} />
      <AddDialog open={adding} onClose={() => setAdding(false)} doc={doc} started={started} commit={commit} />
      <QuickDialog open={quick} onClose={() => setQuick(false)} doc={doc} commit={commit} />
    </div>
  );
}

type Commit = (config: TurnierConfig, reason: string, auditAction: string, auditDetails?: unknown) => Promise<void>;

function ImportDialog({ open, onClose, doc, started, commit, state }: { open: boolean; onClose: () => void; doc: TournamentDoc; started: boolean; commit: Commit; state: AdminDocState }) {
  const [events, setEvents] = useState<EventInfo[] | null>(null);
  const [eventId, setEventId] = useState(doc.eventId ?? "");
  const [people, setPeople] = useState<Participant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    api<{ events: EventInfo[] }>("/api/admin/events")
      .then((r) => {
        setEvents(r.events);
        if (!eventId && r.events.length === 1) setEventId(r.events[0]!.id);
      })
      .catch((err) => setError(errorText(err)));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadPeople(id = eventId) {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ participants: Participant[] }>(`/api/admin/events/${encodeURIComponent(id)}/participants`);
      setPeople(r.participants);
    } catch (err) {
      setError(errorText(err));
      setPeople(null);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (open && eventId) void loadPeople(eventId);
    if (!open) setPeople(null);
  }, [open, eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const imported = doc.config.gruppen.some((g) => g.spieler.some((p) => p.registrationId));

  return (
    <Dialog open={open} onClose={onClose} title={imported ? "Mit Anmeldungen abgleichen" : "Anmeldungen übernehmen"} wide>
      <div className="space-y-4">
        <SelectField label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)}>
          <option value="">Event wählen</option>
          {events?.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name} ({ev.date})
            </option>
          ))}
        </SelectField>
        {error && <Notice kind="error">{error}</Notice>}
        {loading && <Spinner label="Lade Anmeldungen …" />}
        {people && !loading && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {(["confirmed", "registered", "waitlist", "cancelled", "excluded"] as const).map((s) => {
                const n = people.filter((p) => p.status === s).length;
                return n ? (
                  <Badge key={s} kind={s === "confirmed" ? "default" : "muted"}>
                    {n} {STATUS_TEXT[s]}
                  </Badge>
                ) : null;
              })}
              <Button variant="quiet" onClick={() => void loadPeople()}>
                <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" /> Neu laden
              </Button>
            </div>
            {imported ? (
              <SyncPanel doc={doc} people={people} started={started} eventId={eventId} commit={commit} onDone={onClose} state={state} />
            ) : (
              <FirstImport doc={doc} people={people} eventId={eventId} commit={commit} onDone={onClose} state={state} />
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function FirstImport({ doc, people, eventId, commit, onDone, state }: { doc: TournamentDoc; people: Participant[]; eventId: string; commit: Commit; onDone: () => void; state: AdminDocState }) {
  const selectable = people.filter((p) => p.status === "confirmed" || p.status === "waitlist" || p.status === "registered");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(people.filter((p) => p.status === "confirmed").map((p) => p.registrationId)));
  const [groupCount, setGroupCount] = useState(Math.max(1, doc.config.gruppen.length || 3));
  const [busy, setBusy] = useState(false);
  const noneConfirmed = !people.some((p) => p.status === "confirmed");

  async function run() {
    setBusy(true);
    const chosen = selectable.filter((p) => picked.has(p.registrationId));
    const config = importParticipants(doc.config, chosen, groupCount);
    if (eventId !== doc.eventId) {
      const out = await state.save({ config, eventId, runtime: hasPlan(doc.plan) ? { ...doc.runtime, planStale: true } : doc.runtime, auditAction: "import", auditDetails: { eventId, personen: chosen.length } });
      setBusy(false);
      if (out) onDone();
      return;
    }
    await commit(config, "Anmeldungen übernommen", "import", { eventId, personen: chosen.length });
    setBusy(false);
    onDone();
  }

  return (
    <div className="space-y-4">
      {noneConfirmed && <Notice kind="warning">Noch niemand hat den Status „dabei“. Ist die Losung schon veröffentlicht?</Notice>}
      <SelectField label="Auf wie viele Gruppen verteilen?" help="Nach Playtomic-Level, die stärksten in die erste Gruppe. Danach von Hand anpassen." value={groupCount} onChange={(e) => setGroupCount(Number(e.target.value))}>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </SelectField>
      <div className="overflow-x-auto">
        <table className="pcf-table compact">
          <thead>
            <tr>
              <th>
                <span className="sr-only">Auswahl</span>
              </th>
              <th>Name</th>
              <th className="num">Level</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {selectable.map((p) => (
              <tr key={p.registrationId}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${participantName(p)} übernehmen`}
                    className="size-5 accent-neutraldark"
                    checked={picked.has(p.registrationId)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(p.registrationId);
                      else next.delete(p.registrationId);
                      setPicked(next);
                    }}
                  />
                </td>
                <td>{participantName(p)}</td>
                <td className="num">{fmtLevel(p.level)}</td>
                <td>{STATUS_TEXT[p.status]}{p.status === "waitlist" && p.rank ? ` (${p.rank})` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="primary" disabled={busy || picked.size === 0} onClick={() => void run()}>
        {picked.size} {picked.size === 1 ? "Person" : "Personen"} übernehmen und verteilen
      </Button>
    </div>
  );
}

function SyncPanel({ doc, people, started, eventId, commit, onDone, state }: { doc: TournamentDoc; people: Participant[]; started: boolean; eventId: string; commit: Commit; onDone: () => void; state: AdminDocState }) {
  const diff = useMemo(() => diffWithEvent(doc.config, people), [doc.config, people]);
  const [add, setAdd] = useState<Record<string, string | null>>(() => Object.fromEntries(diff.added.map((p) => [p.registrationId, closestGroup(doc.config, p.level)])));
  const [remove, setRemove] = useState<Set<string>>(() => new Set(diff.removed.map((r) => r.player.id)));
  const [update, setUpdate] = useState<Set<string>>(() => new Set(diff.changed.map((c) => c.player.id)));
  const [busy, setBusy] = useState(false);
  const dropFrom = started ? nextReplanStart(doc.config, doc.plan, doc.results, nowMinutesOn(doc.datum)) : null;
  const nothing = diff.added.length + diff.removed.length + diff.changed.length === 0;

  async function run() {
    setBusy(true);
    const sel = {
      add: diff.added.filter((p) => add[p.registrationId]).map((p) => ({ participant: p, gruppeId: add[p.registrationId]! })),
      remove: [...remove],
      update: [...update],
    };
    const config = applySync(doc.config, people, sel, { started, dropFrom });
    if (eventId !== doc.eventId) await state.save({ eventId });
    await commit(config, "Abgleich mit den Anmeldungen", "abgleich", { neu: sel.add.length, raus: sel.remove.length, geaendert: sel.update.length });
    setBusy(false);
    onDone();
  }

  if (nothing) return <Notice kind="success">Alles aktuell: Das Turnier passt zu den Anmeldungen.</Notice>;

  return (
    <div className="space-y-6">
      {started && <Notice kind="info">Das Turnier läuft. Neue Personen kommen ab {dropFrom != null ? `${toHHMM(dropFrom)} Uhr` : "der nächsten Runde"} dazu, Abgemeldete fallen ab dann aus. Gespielte Runden bleiben.</Notice>}
      {diff.added.length > 0 && (
        <section>
          <h3 className="type-h3">Neu dabei ({diff.added.length})</h3>
          <ul className="mt-2 divide-y divide-border">
            {diff.added.map((p) => (
              <li key={p.registrationId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Checkbox
                  label={participantName(p)}
                  help={`Level ${fmtLevel(p.level)}${p.gender ? `, ${p.gender}` : ""}`}
                  checked={!!add[p.registrationId]}
                  onChange={(v) => setAdd({ ...add, [p.registrationId]: v ? closestGroup(doc.config, p.level) : null })}
                />
                {add[p.registrationId] && (
                  <select aria-label={`Gruppe für ${participantName(p)}`} className="min-h-touch rounded-sm border border-field-border bg-white px-3" value={add[p.registrationId]!} onChange={(e) => setAdd({ ...add, [p.registrationId]: e.target.value })}>
                    {doc.config.gruppen.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {diff.removed.length > 0 && (
        <section>
          <h3 className="type-h3">Nicht mehr dabei ({diff.removed.length})</h3>
          <ul className="mt-2 divide-y divide-border">
            {diff.removed.map((r) => (
              <li key={r.player.id} className="py-1">
                <Checkbox
                  label={r.player.name}
                  help={`${doc.config.gruppen.find((g) => g.id === r.gruppeId)?.name ?? ""} · ${r.status === "fehlt" ? "nicht mehr in den Anmeldungen" : STATUS_TEXT[r.status]} · ${started ? "fällt aus" : "wird entfernt"}`}
                  checked={remove.has(r.player.id)}
                  onChange={(v) => {
                    const n = new Set(remove);
                    if (v) n.add(r.player.id);
                    else n.delete(r.player.id);
                    setRemove(n);
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {diff.changed.length > 0 && (
        <section>
          <h3 className="type-h3">Geändert ({diff.changed.length})</h3>
          <ul className="mt-2 divide-y divide-border">
            {diff.changed.map((c) => (
              <li key={c.player.id} className="py-1">
                <Checkbox
                  label={c.player.name}
                  help={c.changes.join(", ")}
                  checked={update.has(c.player.id)}
                  onChange={(v) => {
                    const n = new Set(update);
                    if (v) n.add(c.player.id);
                    else n.delete(c.player.id);
                    setUpdate(n);
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div>
        <Button variant="primary" disabled={busy} onClick={() => void run()}>
          {hasPlan(doc.plan) ? "Übernehmen und neu planen" : "Auswahl übernehmen"}
        </Button>
        {hasPlan(doc.plan) && <p className="mt-2 text-text-muted">{started ? "Gespielte Runden bleiben, die kommenden werden neu gepaart." : "Noch keine Ergebnisse: Der Spielplan wird komplett neu erstellt."}</p>}
      </div>
    </div>
  );
}

function timeOrNull(v: string): number | null {
  return /^\d{1,2}:\d{2}$/.test(v) ? toMin(v) : null;
}

function PlayerDialog({ playerId, onClose, doc, started, commit }: { playerId: string | null; onClose: () => void; doc: TournamentDoc; started: boolean; commit: Commit }) {
  const found = playerId ? doc.config.gruppen.flatMap((g) => g.spieler.map((p) => ({ p, g }))).find((x) => x.p.id === playerId) : undefined;
  const [name, setName] = useState(found?.p.name ?? "");
  const [level, setLevel] = useState(found?.p.level != null ? String(found.p.level).replace(".", ",") : "");
  const [geschlecht, setGeschlecht] = useState<string>(found?.p.geschlecht ?? "");
  const [gruppe, setGruppe] = useState(found?.g.id ?? "");
  const [ab, setAb] = useState(found?.p.ab != null ? toHHMM(found.p.ab) : "");
  const [bis, setBis] = useState(found?.p.bis != null ? toHHMM(found.p.bis) : "");
  const [busy, setBusy] = useState(false);
  if (!found) return null;
  const { p } = found;
  const played = hasPlayed(doc.plan, doc.results, p.id);
  const dropAt = hasPlan(doc.plan) ? nextReplanStart(doc.config, doc.plan, doc.results, nowMinutesOn(doc.datum)) : null;
  const levelNum = level.trim() === "" ? null : Number(level.replace(",", "."));
  const levelError = levelNum != null && (!Number.isFinite(levelNum) || levelNum < 0 || levelNum > 7) ? "Gib ein Level zwischen 0 und 7 ein." : null;

  async function run(config: TurnierConfig, reason: string, action: string) {
    setBusy(true);
    await commit(config, reason, action, { person: p.name });
    setBusy(false);
    onClose();
  }

  function save() {
    if (!name.trim() || levelError) return;
    const patch: Partial<Spieler> = { name: name.trim(), level: levelNum, geschlecht: (geschlecht || null) as Geschlecht | null, ab: timeOrNull(ab), bis: timeOrNull(bis) };
    void run(updatePlayer(doc.config, p.id, patch, gruppe), `${name.trim()} bearbeitet`, "person-bearbeitet");
  }

  return (
    <Dialog open={!!playerId} onClose={onClose} title={p.name}>
      <div className="space-y-4">
        {p.bis != null && hasPlan(doc.plan) && (
          <Notice kind="info">
            Fällt aus ab {toHHMM(p.bis)} Uhr.{" "}
            <button type="button" className="font-semibold text-primary-dark underline" disabled={busy} onClick={() => void run(updatePlayer(doc.config, p.id, { bis: null }), `${p.name} spielt wieder mit`, "person-zurueck")}>
              Spielt doch wieder mit
            </button>
          </Notice>
        )}
        {p.bis == null && dropAt != null && (
          <div>
            <Button variant="primary" disabled={busy} onClick={() => void run(updatePlayer(doc.config, p.id, { bis: dropAt }), `${p.name} fällt aus`, "person-faellt-aus")}>
              Fällt aus ab {toHHMM(dropAt)} Uhr
            </Button>
            <p className="mt-2 text-text-muted">Die kommenden Runden werden ohne {p.name} neu gepaart.</p>
          </div>
        )}
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} required error={!name.trim() ? "Gib einen Namen ein." : null} />
        <Field label="Playtomic-Level" inputMode="decimal" value={level} onChange={(e) => setLevel(e.target.value)} error={levelError} />
        <SelectField label="Geschlecht" value={geschlecht} onChange={(e) => setGeschlecht(e.target.value)}>
          <option value="">ohne Angabe</option>
          <option value="w">weiblich</option>
          <option value="m">männlich</option>
          <option value="d">divers</option>
        </SelectField>
        <SelectField label="Gruppe" value={gruppe} onChange={(e) => setGruppe(e.target.value)} disabled={played} help={played ? "Hat schon gespielt, die Gruppe bleibt." : undefined}>
          {doc.config.gruppen.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Ab (Uhrzeit)" type="time" value={ab} onChange={(e) => setAb(e.target.value)} />
          <Field label="Bis (Uhrzeit)" type="time" value={bis} onChange={(e) => setBis(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={dropAt != null ? "secondary" : "primary"} disabled={busy} onClick={save}>
            Änderungen speichern
          </Button>
          {!played && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                if (confirm(`${p.name} aus dem Turnier entfernen?`)) void run(removePlayer(doc.config, p.id), `${p.name} entfernt`, "person-entfernt");
              }}
            >
              Entfernen
            </Button>
          )}
        </div>
        {started && <p className="text-text-muted">Änderungen planen die kommenden Runden neu, gespielte bleiben.</p>}
      </div>
    </Dialog>
  );
}

function AddDialog({ open, onClose, doc, started, commit }: { open: boolean; onClose: () => void; doc: TournamentDoc; started: boolean; commit: Commit }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState("");
  const [geschlecht, setGeschlecht] = useState("");
  const [gruppe, setGruppe] = useState(doc.config.gruppen[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const from = started ? nextReplanStart(doc.config, doc.plan, doc.results, nowMinutesOn(doc.datum)) : null;
  const levelNum = level.trim() === "" ? null : Number(level.replace(",", "."));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    await commit(
      addPlayers(doc.config, gruppe || doc.config.gruppen[0]!.id, [{ name: name.trim(), level: Number.isFinite(levelNum) ? levelNum : null, geschlecht: (geschlecht || null) as Geschlecht | null, ab: from }]),
      `${name.trim()} hinzugefügt`,
      "person-hinzugefuegt",
      { person: name.trim() },
    );
    setBusy(false);
    setName("");
    setLevel("");
    onClose();
  }
  return (
    <Dialog open={open} onClose={onClose} title="Person hinzufügen">
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
        <Field label="Playtomic-Level" inputMode="decimal" value={level} onChange={(e) => setLevel(e.target.value)} />
        <SelectField label="Geschlecht" value={geschlecht} onChange={(e) => setGeschlecht(e.target.value)}>
          <option value="">ohne Angabe</option>
          <option value="w">weiblich</option>
          <option value="m">männlich</option>
          <option value="d">divers</option>
        </SelectField>
        <SelectField label="Gruppe" value={gruppe} onChange={(e) => setGruppe(e.target.value)}>
          {doc.config.gruppen.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </SelectField>
        {from != null && <p className="text-text-muted">Spielt ab {toHHMM(from)} Uhr mit.</p>}
        <Button type="submit" variant="primary" disabled={busy}>
          Person hinzufügen
        </Button>
      </form>
    </Dialog>
  );
}

function QuickDialog({ open, onClose, doc, commit }: { open: boolean; onClose: () => void; doc: TournamentDoc; commit: Commit }) {
  const [text, setText] = useState("");
  const [gruppe, setGruppe] = useState(doc.config.gruppen[0]?.id ?? "");
  const entries = parseQuickEntry(text);
  return (
    <Dialog open={open} onClose={onClose} title="Schnellerfassung">
      <div className="space-y-4">
        <div>
          <label htmlFor="schnell" className="mb-2 block font-semibold">
            Eine Person je Zeile
          </label>
          <p className="mb-2 text-text-muted">Optional mit Semikolon: „Anna Muster; level=3,5; w; ab=11:00“</p>
          <textarea id="schnell" value={text} onChange={(e) => setText(e.target.value)} className="block min-h-40 w-full rounded-sm border border-field-border bg-white px-3 py-2" />
        </div>
        <SelectField label="Gruppe" value={gruppe} onChange={(e) => setGruppe(e.target.value)}>
          {doc.config.gruppen.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </SelectField>
        <Button
          variant="primary"
          disabled={entries.length === 0}
          onClick={async () => {
            await commit(addPlayers(doc.config, gruppe, entries.map((e) => ({ name: e.name, level: e.level ?? null, geschlecht: e.geschlecht ?? null, ab: e.ab ?? null, bis: e.bis ?? null }))), "Schnellerfassung", "schnellerfassung", { personen: entries.length });
            setText("");
            onClose();
          }}
        >
          {entries.length} {entries.length === 1 ? "Person" : "Personen"} hinzufügen
        </Button>
      </div>
    </Dialog>
  );
}
