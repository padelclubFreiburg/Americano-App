/** Format: Zeiten, Courts, Gruppen, Zeitfenster, gesperrte Zeiten, Wertung, Paarung. */
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  GROUP_LETTERS,
  KLASSISCH_VORLAGE,
  WINTER_VORLAGE,
  applyFormat,
  deepClone,
  hasPlan,
  timeline,
  generatePlan,
  toHHMM,
  toMin,
  validateConfig,
  type TurnierConfig,
  type Zuteilung,
} from "../../engine";
import type { TournamentDoc } from "../../shared/api";
import { Button, Card, Checkbox, Field, Notice, SelectField } from "../ui";
import { hasAnyResult } from "./logic";
import type { AdminDocState } from "./useAdminDoc";

function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <Field label={label} type="time" value={toHHMM(value)} onChange={(e) => /^\d{1,2}:\d{2}$/.test(e.target.value) && onChange(toMin(e.target.value))} required />;
}

function NumberField({ label, value, onChange, min = 0, max = 999, help }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; help?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text);
  const error = text === "" || !Number.isInteger(n) || n < min || n > max ? `Gib eine ganze Zahl von ${min} bis ${max} ein.` : null;
  return (
    <Field
      label={label}
      help={help}
      inputMode="numeric"
      value={text}
      error={error}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== "" && Number.isInteger(v) && v >= min && v <= max) onChange(v);
      }}
    />
  );
}

export function FormatTab({ state, doc }: { state: AdminDocState; doc: TournamentDoc }) {
  const [draft, setDraft] = useState<TurnierConfig>(() => deepClone(doc.config));
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(deepClone(doc.config)), [doc.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const started = hasAnyResult(doc.plan, doc.results);
  const dirty = JSON.stringify(draft) !== JSON.stringify(doc.config);
  const v = useMemo(() => validateConfig(draft), [draft]);
  const preview = useMemo(() => {
    if (v.errors.length) return null;
    try {
      const p = generatePlan(draft);
      const slots = timeline(p);
      const counts: Record<string, number> = {};
      for (const s of slots) for (const m of s.matches) for (const id of [...m.team1, ...m.team2]) counts[id] = (counts[id] ?? 0) + 1;
      const vals = Object.values(counts);
      return { slots: slots.length, matches: slots.reduce((s, x) => s + x.matches.length, 0), min: vals.length ? Math.min(...vals) : 0, max: vals.length ? Math.max(...vals) : 0 };
    } catch {
      return null;
    }
  }, [draft, v.errors.length]);

  const set = (fn: (c: TurnierConfig) => void) =>
    setDraft((d) => {
      const c = deepClone(d);
      fn(c);
      return c;
    });

  async function save() {
    const out = await state.saveConfig(draft, "format", null);
    if (out) {
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    }
  }

  function setCourtCount(n: number) {
    set((c) => {
      const old = c.courts;
      c.courts = Array.from({ length: n }, (_, i) => i + 1);
      for (const t of c.timeslots) {
        const hadAll = old.every((x) => t.courts.includes(x));
        t.courts = hadAll ? c.courts.slice() : t.courts.filter((x) => x <= n);
      }
    });
  }

  return (
    <div className="space-y-6">
      {started && <Notice kind="warning">Das Turnier läuft schon. Änderungen am Format wirken nur auf Runden, die neu geplant werden (Spielplan → „Neu planen“).</Notice>}

      <Card>
        <h2 className="type-h3">Vorlage</h2>
        <p className="mb-3 text-text-muted">Setzt Gruppen, Zeiten und Zeitfenster neu. Die Personen bleiben erhalten (der Reihe nach verteilt, danach unter „Teilnehmende“ nach Level verteilen).</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={started} onClick={() => setDraft(applyFormat(draft, WINTER_VORLAGE))}>
            Feste Gruppen im Wechsel
          </Button>
          <Button disabled={started} onClick={() => setDraft(applyFormat(draft, KLASSISCH_VORLAGE))}>
            Klassisch (eine Gruppe)
          </Button>
        </div>
      </Card>

      <Card>
        <h2 className="type-h3 mb-4">Turnier</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" value={draft.meta.name} onChange={(e) => set((c) => (c.meta.name = e.target.value))} required />
          <Field label="Datum" type="date" value={draft.meta.datum} onChange={(e) => set((c) => (c.meta.datum = e.target.value))} required />
          <TimeField label="Beginn" value={draft.zeit.start} onChange={(x) => set((c) => (c.zeit.start = x))} />
          <TimeField label="Ende" value={draft.zeit.ende} onChange={(x) => set((c) => (c.zeit.ende = x))} />
          <NumberField label="Matchdauer (Minuten)" min={3} max={120} value={draft.zeit.matchdauer_min} onChange={(x) => set((c) => (c.zeit.matchdauer_min = x))} />
          <NumberField label="Wechselzeit (Minuten)" min={0} max={60} help="Pause zwischen zwei Runden" value={draft.zeit.wechselzeit_min} onChange={(x) => set((c) => (c.zeit.wechselzeit_min = x))} />
          <NumberField label="Anzahl Courts" min={1} max={20} value={draft.courts.length} onChange={setCourtCount} />
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h3">Gruppen</h2>
          <Button
            disabled={draft.gruppen.length >= 26}
            onClick={() =>
              set((c) => {
                const id = GROUP_LETTERS.split("").find((l) => !c.gruppen.some((g) => g.id === l))!;
                c.gruppen.push({ id, name: `Gruppe ${id}`, spieler: [] });
                if (c.timeslots[0]) c.timeslots[0].gruppen.push(id);
              })
            }
          >
            <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Gruppe hinzufügen
          </Button>
        </div>
        <ul className="space-y-3">
          {draft.gruppen.map((g, gi) => (
            <li key={g.id} className="flex items-end gap-2">
              <Field className="grow" label={`Name der Gruppe ${g.id}`} value={g.name} onChange={(e) => set((c) => (c.gruppen[gi]!.name = e.target.value))} />
              <Button
                aria-label={`${g.name} löschen`}
                disabled={g.spieler.length > 0}
                title={g.spieler.length > 0 ? "Nur leere Gruppen lassen sich löschen" : undefined}
                onClick={() =>
                  set((c) => {
                    c.gruppen.splice(gi, 1);
                    for (const t of c.timeslots) t.gruppen = t.gruppen.filter((x) => x !== g.id);
                  })
                }
              >
                <Trash2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        {draft.gruppen.some((g) => g.spieler.length > 0) && <p className="mt-3 text-text-muted">Gruppen mit Personen lassen sich erst löschen, wenn sie leer sind.</p>}
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="type-h3">Zeitfenster</h2>
            <p className="text-text-muted">Wann welche Gruppen auf welchen Courts spielen. Gruppen im selben Zeitfenster teilen sich die Courts.</p>
          </div>
          <Button
            onClick={() =>
              set((c) => {
                let n = c.timeslots.length + 1;
                while (c.timeslots.some((t) => t.id === `ts${n}`)) n++;
                c.timeslots.push({ id: `ts${n}`, von: c.zeit.start, bis: c.zeit.ende, gruppen: c.gruppen.map((g) => g.id), courts: c.courts.slice(), zuteilung: "ausgleich" });
              })
            }
          >
            <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Zeitfenster hinzufügen
          </Button>
        </div>
        <ul className="space-y-4">
          {draft.timeslots.map((t, ti) => (
            <li key={t.id} className="rounded-lg border border-border bg-white p-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <TimeField label="Von" value={t.von} onChange={(x) => set((c) => (c.timeslots[ti]!.von = x))} />
                <TimeField label="Bis" value={t.bis} onChange={(x) => set((c) => (c.timeslots[ti]!.bis = x))} />
                <SelectField label="Courts verteilen" value={t.zuteilung ?? "ausgleich"} onChange={(e) => set((c) => (c.timeslots[ti]!.zuteilung = e.target.value as Zuteilung))}>
                  <option value="wechsel">Gruppen im Wechsel (je Runde eine Gruppe)</option>
                  <option value="ausgleich">Fair nach Spielanteil</option>
                </SelectField>
              </div>
              <fieldset className="mt-3">
                <legend className="font-semibold">Gruppen</legend>
                <div className="flex flex-wrap gap-x-6">
                  {draft.gruppen.map((g) => (
                    <Checkbox
                      key={g.id}
                      label={g.name}
                      checked={t.gruppen.includes(g.id)}
                      onChange={(on) =>
                        set((c) => {
                          const ts = c.timeslots[ti]!;
                          ts.gruppen = on ? c.gruppen.map((x) => x.id).filter((id) => id === g.id || ts.gruppen.includes(id)) : ts.gruppen.filter((x) => x !== g.id);
                        })
                      }
                    />
                  ))}
                </div>
              </fieldset>
              <fieldset className="mt-1">
                <legend className="font-semibold">Courts</legend>
                <div className="flex flex-wrap gap-x-6">
                  {draft.courts.map((court) => (
                    <Checkbox
                      key={court}
                      label={`Court ${court}`}
                      checked={t.courts.includes(court)}
                      onChange={(on) =>
                        set((c) => {
                          const ts = c.timeslots[ti]!;
                          ts.courts = on ? [...ts.courts, court].sort((a, b) => a - b) : ts.courts.filter((x) => x !== court);
                        })
                      }
                    />
                  ))}
                </div>
              </fieldset>
              <Button variant="quiet" className="mt-2" onClick={() => set((c) => c.timeslots.splice(ti, 1))}>
                Zeitfenster entfernen
              </Button>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="type-h3">Gesperrte Zeiten</h2>
            <p className="text-text-muted">z. B. Tombola oder Mittagspause: In dieser Zeit beginnt keine Runde.</p>
          </div>
          <Button onClick={() => set((c) => c.blockierte_fenster.push({ von: c.zeit.start + 60, bis: c.zeit.start + 80, bezeichnung: "Pause" }))}>
            <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" /> Sperrzeit hinzufügen
          </Button>
        </div>
        <ul className="space-y-3">
          {draft.blockierte_fenster.map((b, bi) => (
            <li key={bi} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
              <TimeField label="Von" value={b.von} onChange={(x) => set((c) => (c.blockierte_fenster[bi]!.von = x))} />
              <TimeField label="Bis" value={b.bis} onChange={(x) => set((c) => (c.blockierte_fenster[bi]!.bis = x))} />
              <Field label="Bezeichnung" value={b.bezeichnung ?? ""} onChange={(e) => set((c) => (c.blockierte_fenster[bi]!.bezeichnung = e.target.value))} />
              <Button aria-label="Sperrzeit entfernen" onClick={() => set((c) => c.blockierte_fenster.splice(bi, 1))}>
                <Trash2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="type-h3 mb-4">Paarung und Wertung</h2>
        <Checkbox
          label="Teams nach Level ausgleichen"
          help="Die Paarungen achten zusätzlich darauf, dass beide Teams eines Matches ähnlich stark sind (nur wenn alle vier ein Playtomic-Level haben)."
          checked={draft.paarung.levelAusgleich}
          onChange={(x) => set((c) => (c.paarung.levelAusgleich = x))}
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <NumberField label="Mindestens Runden für die Wertung" min={0} max={50} value={draft.scoring.mindest_runden_wertung} onChange={(x) => set((c) => (c.scoring.mindest_runden_wertung = x))} />
          <NumberField label="Warnung ab Punkten je Team" min={1} max={999} help="Gegen Tippfehler bei der Eingabe" value={draft.scoring.max_punkte_plausibilitaet} onChange={(x) => set((c) => (c.scoring.max_punkte_plausibilitaet = x))} />
        </div>
      </Card>

      <div className="space-y-3">
        {v.errors.map((e, i) => (
          <Notice key={`e${i}`} kind="error">
            {e.message}
          </Notice>
        ))}
        {v.warnings.map((w, i) => (
          <Notice key={`w${i}`} kind="warning">
            {w.message}
          </Notice>
        ))}
        {preview && (
          <p className="text-text-muted">
            Vorschau: {preview.slots} Runden, {preview.matches} Matches, je Person {preview.min === preview.max ? preview.min : `${preview.min}–${preview.max}`} Matches.
          </p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 space-y-3 border-t border-border bg-white px-4 py-4 sm:mx-0 sm:px-0">
        {state.saveError && <Notice kind="error">{state.saveError}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={!dirty || state.saving || !draft.meta.name.trim()} onClick={() => void save()}>
            {state.saving ? "Speichere …" : "Format speichern"}
          </Button>
          {dirty && (
            <Button variant="quiet" onClick={() => setDraft(deepClone(doc.config))}>
              Verwerfen
            </Button>
          )}
          {saved && <span role="status">Gespeichert{hasPlan(doc.plan) ? ". Plane unter „Spielplan“ neu, damit es wirkt." : "."}</span>}
        </div>
      </div>
    </div>
  );
}
