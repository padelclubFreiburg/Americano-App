import { describe, expect, it } from "vitest";
import {
  WINTER_VORLAGE,
  applyFormat,
  computeRanking,
  defaultConfig,
  generatePlan,
  getGroupStatus,
  normalizeConfig,
  playersOfMatch,
  replan,
  suggestGroups,
  timeline,
  validateConfig,
  type Ergebnisse,
  type Plan,
  type TurnierConfig,
} from "../src/engine";

function winterConfig(withLevels = false): TurnierConfig {
  let c = defaultConfig("Winter-Americano", "2026-12-19", 20261219);
  c = applyFormat(c, WINTER_VORLAGE);
  let n = 1;
  for (const g of c.gruppen) {
    for (let i = 0; i < 12; i++) {
      g.spieler.push({ id: `p${String(n).padStart(3, "0")}`, name: `Person ${n}`, level: withLevels ? 1 + ((n * 7) % 50) / 10 : null });
      n++;
    }
  }
  return c;
}

function allMatches(plan: Plan) {
  return Object.values(plan.groups).flatMap((g) => g.rounds.flatMap((r) => r.matches));
}

function enterAll(plan: Plan, upToSlot = Infinity): Ergebnisse {
  const res: Ergebnisse = {};
  for (const s of timeline(plan)) {
    if (s.nr > upToSlot) break;
    for (const m of s.matches) res[m.match_id] = { team1: 16, team2: 10, players: playersOfMatch(m), version: 1, updatedAt: "", updatedBy: "test" };
  }
  return res;
}

describe("Winter-Format (Gruppen im Wechsel)", () => {
  const config = winterConfig();
  const plan = generatePlan(config);

  it("ist gültig", () => {
    expect(validateConfig(config).errors).toEqual([]);
  });

  it("ergibt 15 Slots mit 45 Matches, A/B/C reihum", () => {
    const slots = timeline(plan);
    expect(slots).toHaveLength(15);
    expect(allMatches(plan)).toHaveLength(45);
    expect(slots.map((s) => s.rounds.map((r) => r.gruppeId).join(""))).toEqual("ABCABCABCABCABC".split(""));
    expect(slots[0]!.start).toBe(600);
    expect(slots[14]!.ende).toBe(780);
    for (const s of slots) expect(s.matches.map((m) => m.court)).toEqual([1, 2, 3]);
  });

  it("jede Person spielt genau 5 Matches, ohne Pause in ihrer Runde", () => {
    const counts: Record<string, number> = {};
    for (const m of allMatches(plan)) for (const p of playersOfMatch(m)) counts[p] = (counts[p] ?? 0) + 1;
    expect(Object.keys(counts)).toHaveLength(36);
    expect(new Set(Object.values(counts))).toEqual(new Set([5]));
  });

  it("keine Partnerschaft wiederholt sich", () => {
    const seen = new Set<string>();
    for (const m of allMatches(plan)) {
      for (const t of [m.team1, m.team2]) {
        const key = [...t].sort().join("+");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it("ist deterministisch", () => {
    expect(generatePlan(config)).toEqual(plan);
  });

  it("Rangliste nach Gesamtpunkten, vorläufig bis alles eingetragen ist", () => {
    const partial = enterAll(plan, 3);
    const r = computeRanking(config, plan, partial, "A");
    expect(r.mode).toBe("punkte");
    expect(r.vorlaeufig).toBe(true);
    expect(r.rows).toHaveLength(12);
    const full = computeRanking(config, plan, enterAll(plan), "A");
    expect(full.vorlaeufig).toBe(false);
    expect(full.rows.reduce((s, r) => s + r.rounds_played, 0)).toBe(60);
  });

  it("Neuplanung nach Ausfall behält gespielte Runden und hält den Wechsel", () => {
    const results = enterAll(plan, 4); // A1, B1, C1, A2 gespielt
    const c2 = structuredClone(config);
    const gone = c2.gruppen[1]!.spieler[0]!; // fällt in Gruppe B aus, ab jetzt
    gone.bis = 600 + 4 * 12;
    const from: Record<string, number> = {};
    for (const g of c2.gruppen) from[g.id] = Math.max(getGroupStatus(plan, results, g.id).currentRound, getGroupStatus(plan, results, g.id).lastRoundWithResult + 1);
    const { plan: p2, diffs } = replan(c2, plan, from);
    const slots = timeline(p2);
    expect(slots.map((s) => s.rounds.map((r) => r.gruppeId).join(""))).toEqual("ABCABCABCABCABC".split(""));
    // gespielte Runden unverändert
    for (const g of ["A", "B", "C"]) {
      const before = plan.groups[g]!.rounds.filter((r) => r.rundenNr < from[g]!);
      expect(p2.groups[g]!.rounds.slice(0, before.length)).toEqual(before);
    }
    // die Person spielt nicht mehr
    const later = p2.groups.B!.rounds.filter((r) => r.rundenNr >= from.B!);
    for (const r of later) expect(r.verfuegbar).not.toContain(gone.id);
    expect(diffs.B!.roundDiffs.length).toBeGreaterThan(0);
    // 11 Personen auf 3 Courts: zwei Courts, drei Pausen je Runde
    expect(later[0]!.matches).toHaveLength(2);
    expect(later[0]!.freilos).toHaveLength(3);
  });
});

describe("Ausgleich (bisheriges Verhalten)", () => {
  it("klassisch: eine Gruppe mit 14 Personen auf 3 Courts verteilt Pausen fair", () => {
    let c = defaultConfig("Klassisch", "2026-07-25", 42);
    c.gruppen = [{ id: "A", name: "Gruppe A", spieler: Array.from({ length: 14 }, (_, i) => ({ id: `p${i + 1}`, name: `P ${i + 1}` })) }];
    c.zeit = { start: 840, ende: 1080, matchdauer_min: 12, wechselzeit_min: 3 };
    c.timeslots = [{ id: "ts1", von: 840, bis: 1080, gruppen: ["A"], courts: [1, 2, 3], zuteilung: "ausgleich" }];
    const plan = generatePlan(c);
    const rounds = plan.groups.A!.rounds;
    expect(rounds).toHaveLength(16);
    const played: Record<string, number> = {};
    for (const r of rounds) for (const m of r.matches) for (const p of playersOfMatch(m)) played[p] = (played[p] ?? 0) + 1;
    const vals = Object.values(played);
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(1);
  });

  it("liest die Beispiel-Konfiguration der alten App (HH:MM, gesperrte Zeit, ab/bis)", async () => {
    const fs = await import("node:fs");
    const raw = JSON.parse(fs.readFileSync(new URL("../tournament.example.json", import.meta.url), "utf8"));
    const c = normalizeConfig(raw);
    expect(c.zeit.start).toBe(840);
    expect(c.timeslots[0]!.zuteilung).toBe("ausgleich");
    expect(validateConfig(c).errors).toEqual([]);
    const plan = generatePlan(c);
    // während der Tombola (15:30–15:50) gibt es keine Runde
    for (const g of Object.values(plan.groups)) for (const r of g.rounds) expect(r.start >= 950 || r.ende <= 930).toBe(true);
    // Jana (ab 15:00) spielt nicht vorher
    for (const r of plan.groups.A!.rounds) if (r.start < 900) expect(r.verfuegbar).not.toContain("p002");
  });
});

describe("Gruppenvorschlag und Level-Ausgleich", () => {
  it("teilt nach Level in gleich große Gruppen, ohne Level ans Ende", () => {
    const people = Array.from({ length: 37 }, (_, i) => ({ key: `k${i}`, name: `N${i}`, level: i === 5 ? null : i / 10, geschlecht: null }));
    const groups = suggestGroups(people, 3);
    expect(groups.map((g) => g.length)).toEqual([13, 12, 12]);
    expect(groups[0]![0]!.level).toBe(3.6);
    expect(groups[2]![11]!.level).toBeNull();
  });

  it("gleicht Teams nach Level aus", () => {
    const c = winterConfig(true);
    c.paarung.levelAusgleich = true;
    const plan = generatePlan(c);
    const lv: Record<string, number> = {};
    for (const g of c.gruppen) for (const p of g.spieler) lv[p.id] = p.level!;
    const diff = (p: Plan) =>
      allMatches(p).reduce((s, m) => s + Math.abs(lv[m.team1[0]]! + lv[m.team1[1]]! - lv[m.team2[0]]! - lv[m.team2[1]]!), 0) / allMatches(p).length;
    const c0 = structuredClone(c);
    c0.paarung.levelAusgleich = false;
    expect(diff(plan)).toBeLessThan(diff(generatePlan(c0)));
  });
});
