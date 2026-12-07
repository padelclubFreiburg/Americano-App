import { describe, expect, it } from "vitest";
import { applySync, diffWithEvent, hasAnyResult, importParticipants, planOrReplan } from "../src/app/admin/logic";
import { WINTER_VORLAGE, applyFormat, defaultConfig, playersOfMatch, timeline, type Ergebnisse } from "../src/engine";
import type { Runtime } from "../src/shared/api";
import type { Participant } from "../src/shared/events";
import { retentionCutoff } from "../src/worker/retention";

function people(n: number): Participant[] {
  return Array.from({ length: n }, (_, i) => ({
    registrationId: `r${i + 1}`,
    firstName: `Vor${i + 1}`,
    lastName: `Nach${i + 1}`,
    gender: i % 3 === 0 ? "Weiblich" : "Männlich",
    level: i === 3 ? null : 1 + (i % 40) / 10,
    status: i < 36 ? "confirmed" : "waitlist",
    rank: i + 1,
    seeded: false,
  }));
}
const rt: Runtime = { planVersion: 0, changeFlags: {}, rankingModePinned: {}, replanHistory: [] };

describe("Import und Abgleich", () => {
  const base = applyFormat(defaultConfig("W", "2026-12-19", 7), WINTER_VORLAGE);
  const all = people(40);
  const config = importParticipants(base, all.filter((p) => p.status === "confirmed"), 3);

  it("verteilt 36 Personen nach Level auf 3 Gruppen à 12, mit Anmelde-id und Geschlecht", () => {
    expect(config.gruppen.map((g) => g.spieler.length)).toEqual([12, 12, 12]);
    const a = config.gruppen[0]!.spieler.map((p) => p.level ?? 0);
    const c = config.gruppen[2]!.spieler.map((p) => p.level ?? 0);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(Math.max(...c.filter((x) => x > 0)));
    expect(config.gruppen[2]!.spieler.some((p) => p.level == null)).toBe(true);
    expect(config.gruppen.flatMap((g) => g.spieler).every((p) => p.registrationId && p.geschlecht)).toBe(true);
  });

  it("erkennt Abmeldung, Nachrücken und Level-Änderung", () => {
    const changed = all.map((p) => ({ ...p }));
    changed[4]!.status = "cancelled";
    changed[36]!.status = "confirmed";
    changed[7]!.level = 4.9;
    const d = diffWithEvent(config, changed);
    expect(d.added.map((p) => p.registrationId)).toEqual(["r37"]);
    expect(d.removed.map((r) => r.player.registrationId)).toEqual(["r5"]);
    expect(d.changed[0]!.changes[0]).toContain("4,9");
    expect(diffWithEvent(config, all)).toEqual({ added: [], removed: [], changed: [] });
  });

  it("vor dem Start: entfernt; nach dem Start: fällt aus, neue kommen später dazu", () => {
    const changed = all.map((p) => ({ ...p }));
    changed[4]!.status = "cancelled";
    changed[36]!.status = "confirmed";
    const d = diffWithEvent(config, changed);
    const sel = { add: [{ participant: d.added[0]!, gruppeId: "B" }], remove: [d.removed[0]!.player.id], update: [] };
    const before = applySync(config, changed, sel, { started: false, dropFrom: null });
    expect(before.gruppen.flatMap((g) => g.spieler)).toHaveLength(36);
    const after = applySync(config, changed, sel, { started: true, dropFrom: 648 });
    const gone = after.gruppen.flatMap((g) => g.spieler).find((p) => p.registrationId === "r5")!;
    const neu = after.gruppen.flatMap((g) => g.spieler).find((p) => p.registrationId === "r37")!;
    expect(gone.bis).toBe(648);
    expect(neu.ab).toBe(648);
    // Wer ausgefallen ist, erscheint im nächsten Abgleich nicht erneut
    expect(diffWithEvent(after, changed).removed).toHaveLength(0);
  });

  it("planOrReplan: erst komplett, nach Ergebnissen nur die kommenden Runden", () => {
    const first = planOrReplan(config, { groups: {} }, {}, rt, "test", "Plan erstellt", null);
    expect(first.fresh).toBe(true);
    expect(timeline(first.plan)).toHaveLength(15);
    const results: Ergebnisse = {};
    for (const s of timeline(first.plan).slice(0, 3)) for (const m of s.matches) results[m.match_id] = { team1: 15, team2: 9, players: playersOfMatch(m), version: 1, updatedAt: "", updatedBy: "t" };
    expect(hasAnyResult(first.plan, results)).toBe(true);
    const c2 = structuredClone(config);
    c2.gruppen[0]!.spieler[0]!.bis = 636;
    const second = planOrReplan(c2, first.plan, results, first.runtime, "test", "Ausfall", null);
    expect(second.fresh).toBe(false);
    expect(second.runtime.planVersion).toBe(2);
    expect(second.lines.length).toBeGreaterThan(0);
    for (const s of timeline(second.plan).slice(0, 3)) for (const m of s.matches) expect(results[m.match_id]!.players).toEqual(playersOfMatch(m));
  });
});

describe("Speicherfrist", () => {
  it("löscht Turniere, deren Turniertag mehr als 5 Jahre zurückliegt", () => {
    expect(retentionCutoff(new Date("2031-12-20T03:00:00Z"))).toBe("2026-12-20");
  });
});
