/**
 * Gesamtplan: Zeitfenster der Reihe nach durchgehen, Courts auf die Gruppen verteilen
 * (fairer Ausgleich oder Wechsel), dann je Gruppe die Runde paaren (solver.ts).
 * Neuplanung (§8): gespielte Runden bleiben, nur der Rest wird neu erzeugt.
 */
import { timeslotRoundGeometry, isAvailable } from "./geometry";
import { completeConfig } from "./config";
import { computeStatsAsOf, emptyPlayerStats, quoteOf, solveRound, type SolveOptions, type StatsByPlayer } from "./solver";
import type { Ergebnisse, Match, Plan, Runde, Spieler, TurnierConfig } from "./types";
import { cmpStr, deepClone, mulberry32, xmur3, type Rng } from "./util";

interface GroupPresent {
  gruppeId: string;
  verfuegbar: string[];
}

interface Frozen {
  frozenUntilRoundNr: number;
  frozenRounds: Runde[];
}

function timeslotRoundRng(seed: number, timeslotId: string, roundIdx: number): Rng {
  return mulberry32(xmur3(`${seed}::pool::${timeslotId}::${roundIdx}`)());
}

function groupQuote(g: GroupPresent, statsByGroup: Record<string, StatsByPlayer>): number {
  const stats = statsByGroup[g.gruppeId]!;
  let played = 0;
  let avail = 0;
  for (const p of g.verfuegbar) {
    played += stats[p]!.gespielteRunden;
    avail += stats[p]!.verfuegbareRunden;
  }
  return avail === 0 ? 0 : played / avail;
}

/** Fairer Anteil, den jede anwesende Person höchstens bekommen kann (Personenzahl und Courts). */
function liveShareCeiling(groups: GroupPresent[], courtPoolSize: number): number {
  const nTotal = groups.reduce((s, g) => s + g.verfuegbar.length, 0);
  if (nTotal === 0) return 0;
  const globalCap = (4 * courtPoolSize) / nTotal;
  const minGroupCap = Math.min(...groups.map((g) => (g.verfuegbar.length > 0 ? (4 * Math.floor(g.verfuegbar.length / 4)) / g.verfuegbar.length : 0)));
  return Math.min(globalCap, minGroupCap);
}

/**
 * Zuteilung „ausgleich“: Courts einzeln an die Gruppe, deren bedürftigstes Quartett die niedrigste
 * Spielquote hat. Gruppen über ihrem fairen Anteil setzen aus, auch wenn ein Court frei bliebe.
 */
export function allocateCourtCounts(groups: GroupPresent[], statsByGroup: Record<string, StatsByPlayer>, courtPoolSize: number, rng: Rng): Record<string, number> {
  const ceiling = liveShareCeiling(groups, courtPoolSize);
  let eligible = groups.filter((g) => groupQuote(g, statsByGroup) <= ceiling + 1e-9);
  if (eligible.length === 0) eligible = groups;
  const scheduled: Record<string, string[]> = {};
  for (const g of eligible) scheduled[g.gruppeId] = [];

  const neediestQuartet = (g: GroupPresent): string[] | null => {
    const already = scheduled[g.gruppeId]!;
    const rest = g.verfuegbar.filter((p) => !already.includes(p));
    if (rest.length < 4) return null;
    const stats = statsByGroup[g.gruppeId]!;
    return rest
      .slice()
      .sort((a, b) => quoteOf(stats[a]!) - quoteOf(stats[b]!) || cmpStr(a, b))
      .slice(0, 4);
  };

  for (let remaining = courtPoolSize; remaining > 0; remaining--) {
    const candidates: { gruppeId: string; quartet: string[]; avg: number }[] = [];
    for (const g of eligible) {
      const quartet = neediestQuartet(g);
      if (!quartet) continue;
      const stats = statsByGroup[g.gruppeId]!;
      candidates.push({ gruppeId: g.gruppeId, quartet, avg: quartet.reduce((s, p) => s + quoteOf(stats[p]!), 0) / 4 });
    }
    if (candidates.length === 0) break;
    const min = Math.min(...candidates.map((c) => c.avg));
    const tied = candidates.filter((c) => c.avg === min);
    const winner = tied.length === 1 ? tied[0]! : tied[Math.floor(rng() * tied.length)]!;
    scheduled[winner.gruppeId] = scheduled[winner.gruppeId]!.concat(winner.quartet);
  }
  const result: Record<string, number> = {};
  for (const g of groups) result[g.gruppeId] = (scheduled[g.gruppeId]?.length ?? 0) / 4;
  return result;
}

/** Court-Nummern vergeben; eine Gruppe behält ihre Courts, wenn sich ihre Anzahl nicht ändert. */
export function assignCourtNumbers(courtPool: number[], counts: Record<string, number>, previous: Record<string, number[]> | null): Record<string, number[]> {
  const available = courtPool.slice();
  const result: Record<string, number[]> = {};
  const pending: { gruppeId: string; count: number }[] = [];
  for (const gruppeId of Object.keys(counts).sort()) {
    const count = counts[gruppeId]!;
    if (count === 0) {
      result[gruppeId] = [];
      continue;
    }
    const prev = previous?.[gruppeId] ?? [];
    if (prev.length === count && prev.every((c) => available.includes(c))) {
      result[gruppeId] = prev.slice().sort((a, b) => a - b);
      for (const c of prev) available.splice(available.indexOf(c), 1);
    } else pending.push({ gruppeId, count });
  }
  for (const g of pending) {
    available.sort((a, b) => a - b);
    result[g.gruppeId] = available.splice(0, g.count);
  }
  return result;
}

function solveOptions(config: TurnierConfig): SolveOptions {
  if (!config.paarung.levelAusgleich) return {};
  const levels: Record<string, number | null | undefined> = {};
  for (const g of config.gruppen) for (const p of g.spieler) levels[p.id] = p.level;
  return { levels };
}

const tsOfRound = (r: Runde) => r.subWindowId.split("_sw")[0]!;

export function generatePlanFromFrozenState(rawConfig: TurnierConfig, seed: number, frozenByGroup: Record<string, Frozen>): Plan {
  const config = completeConfig(rawConfig);
  const opts = solveOptions(config);
  const groupsById = new Map(config.gruppen.map((g) => [g.id, g]));
  const rundenNr: Record<string, number> = {};
  const rounds: Record<string, Runde[]> = {};
  const stats: Record<string, StatsByPlayer> = {};
  for (const g of config.gruppen) {
    const fz = frozenByGroup[g.id] ?? { frozenUntilRoundNr: 0, frozenRounds: [] };
    rundenNr[g.id] = fz.frozenUntilRoundNr;
    rounds[g.id] = fz.frozenRounds.slice();
    stats[g.id] = computeStatsAsOf(fz.frozenRounds);
  }

  const timeslots = config.timeslots.slice().sort((a, b) => a.von - b.von);
  for (const timeslot of timeslots) {
    const participants = timeslot.gruppen.filter((gid) => groupsById.has(gid));
    if (participants.length === 0) continue;

    // Ab wann neu geplant wird: nach der spätesten eingefrorenen Runde dieses Zeitfensters.
    let notBefore: number | null = null;
    let lastFrozen: Runde | null = null;
    for (const gid of participants) {
      const mine = (frozenByGroup[gid]?.frozenRounds ?? []).filter((r) => tsOfRound(r) === timeslot.id);
      for (const r of mine) {
        const resume = r.ende + config.zeit.wechselzeit_min;
        notBefore = notBefore == null ? resume : Math.max(notBefore, resume);
        if (!lastFrozen || r.start > lastFrozen.start) lastFrozen = r;
      }
    }

    const geometry = timeslotRoundGeometry(config, timeslot, notBefore);
    let previous: Record<string, number[]> | null = null;
    // Wechsel: Die nächste Gruppe ist die nach der zuletzt eingefrorenen Gruppe.
    let pointer = lastFrozen ? participants.indexOf(lastFrozen.gruppeId) + 1 : 0;
    let roundIdx = 0;

    for (const geom of geometry) {
      roundIdx++;
      const present: GroupPresent[] = [];
      for (const gid of participants) {
        const verfuegbar = groupsById
          .get(gid)!
          .spieler.filter((p) => isAvailable(p, geom.start, geom.ende))
          .map((p) => p.id)
          .sort();
        if (verfuegbar.length > 0) {
          for (const p of verfuegbar) stats[gid]![p] ??= emptyPlayerStats();
          present.push({ gruppeId: gid, verfuegbar });
        }
      }
      if (present.length === 0) continue;

      if (timeslot.zuteilung === "wechsel") {
        // Reihum die nächste Gruppe mit mindestens 4 Anwesenden; die übrigen haben keine Runde.
        let chosen: GroupPresent | null = null;
        for (let k = 0; k < participants.length; k++) {
          const gid = participants[(pointer + k) % participants.length]!;
          const g = present.find((pg) => pg.gruppeId === gid);
          if (g && g.verfuegbar.length >= 4) {
            chosen = g;
            pointer = (participants.indexOf(gid) + 1) % participants.length;
            break;
          }
        }
        if (!chosen) continue;
        const courts = timeslot.courts.slice(0, Math.floor(chosen.verfuegbar.length / 4)).sort((a, b) => a - b);
        rundenNr[chosen.gruppeId]!++;
        rounds[chosen.gruppeId]!.push(solveRound(chosen.gruppeId, rundenNr[chosen.gruppeId]!, courts, geom, chosen.verfuegbar, stats[chosen.gruppeId]!, seed, opts));
        continue;
      }

      const rng = timeslotRoundRng(seed, timeslot.id, roundIdx);
      const counts = allocateCourtCounts(present, stats, timeslot.courts.length, rng);
      const courtNumbers = assignCourtNumbers(timeslot.courts, counts, previous);
      previous = courtNumbers;
      for (const g of present) {
        rundenNr[g.gruppeId]!++;
        rounds[g.gruppeId]!.push(solveRound(g.gruppeId, rundenNr[g.gruppeId]!, courtNumbers[g.gruppeId] ?? [], geom, g.verfuegbar, stats[g.gruppeId]!, seed, opts));
      }
    }
  }

  const groups: Plan["groups"] = {};
  for (const g of config.gruppen) groups[g.id] = { rounds: rounds[g.id]! };
  return { groups };
}

export function generatePlan(config: TurnierConfig, seed = config.meta.seed): Plan {
  return generatePlanFromFrozenState(config, seed, {});
}

export function emptyPlan(): Plan {
  return { groups: {} };
}

export function hasPlan(plan: Plan | null | undefined): boolean {
  return !!plan && Object.values(plan.groups).some((g) => g.rounds.length > 0);
}

// ---------------------------------------------------------------------------
// Ergebnisse und Status
// ---------------------------------------------------------------------------

export function playersOfMatch(m: Pick<Match, "team1" | "team2">): string[] {
  return [...m.team1, ...m.team2];
}

/** Ergebnis eines Matches, nur wenn es zur aktuellen Besetzung passt (nach Neuplanung wichtig). */
export function resultFor(results: Ergebnisse, m: Match) {
  const r = results[m.match_id];
  if (!r) return null;
  return r.players.join(",") === playersOfMatch(m).join(",") ? r : null;
}

/** Ergebnisse, deren Besetzung nicht mehr zum Plan passt (z. B. nach einer Neuplanung). */
export function orphanedResults(plan: Plan, results: Ergebnisse): string[] {
  const valid = new Set<string>();
  for (const g of Object.values(plan.groups)) for (const r of g.rounds) for (const m of r.matches) if (resultFor(results, m)) valid.add(m.match_id);
  return Object.keys(results).filter((id) => !valid.has(id));
}

export interface GroupStatus {
  /** erste Runde, in der noch Ergebnisse fehlen (totalRounds + 1, wenn alles eingetragen ist) */
  currentRound: number;
  totalRounds: number;
  /** höchste Runde mit mindestens einem Ergebnis, 0 wenn keine */
  lastRoundWithResult: number;
  isFinished: boolean;
}

export function getGroupStatus(plan: Plan, results: Ergebnisse, gruppeId: string): GroupStatus {
  const rounds = plan.groups[gruppeId]?.rounds ?? [];
  let currentRound = 1;
  let lastRoundWithResult = 0;
  let found = false;
  for (const r of rounds) {
    const done = r.matches.every((m) => resultFor(results, m));
    if (r.matches.some((m) => resultFor(results, m))) lastRoundWithResult = r.rundenNr;
    if (!found) {
      if (!done) {
        currentRound = r.rundenNr;
        found = true;
      } else currentRound = r.rundenNr + 1;
    }
  }
  return { currentRound, totalRounds: rounds.length, lastRoundWithResult, isFinished: rounds.length > 0 && rounds.every((r) => r.matches.every((m) => resultFor(results, m))) };
}

export type TurnierStatus = "entwurf" | "geplant" | "laufend" | "abgeschlossen";

export function getStatus(plan: Plan, results: Ergebnisse): TurnierStatus {
  if (!hasPlan(plan)) return "entwurf";
  let open = false;
  let any = false;
  for (const g of Object.values(plan.groups))
    for (const r of g.rounds)
      for (const m of r.matches) {
        if (resultFor(results, m)) any = true;
        else open = true;
      }
  if (!any) return "geplant";
  return open ? "laufend" : "abgeschlossen";
}

// ---------------------------------------------------------------------------
// Neuplanung (§8)
// ---------------------------------------------------------------------------

export interface CourtDiff {
  court: number;
  before?: Match;
  after?: Match;
  changeDescription: string;
}
export interface RoundDiff {
  rundenNr: number;
  changeType: "added" | "removed" | "modified";
  courtDiffs?: CourtDiff[];
}
export interface GroupDiff {
  firstAffectedRoundNr: number;
  roundDiffs: RoundDiff[];
}

function describeChange(removed: string[], added: string[], names: Record<string, string>): string {
  const name = (id: string) => names[id] ?? id;
  if (removed.length === 0 && added.length === 0) return "";
  if (removed.length === added.length) return removed.map((r, i) => `${name(added[i]!)} statt ${name(r)}`).join(", ");
  const bits: string[] = [];
  if (removed.length) bits.push(`${removed.map(name).join(", ")} raus`);
  if (added.length) bits.push(`${added.map(name).join(", ")} neu`);
  return bits.join("; ");
}

export function computeDiff(oldRounds: Runde[], newRounds: Runde[], firstAffected: number, names: Record<string, string>): GroupDiff {
  const oldBy = new Map(oldRounds.filter((r) => r.rundenNr >= firstAffected).map((r) => [r.rundenNr, r]));
  const newBy = new Map(newRounds.filter((r) => r.rundenNr >= firstAffected).map((r) => [r.rundenNr, r]));
  const nrs = [...new Set([...oldBy.keys(), ...newBy.keys()])].sort((a, b) => a - b);
  const roundDiffs: RoundDiff[] = [];
  for (const nr of nrs) {
    const o = oldBy.get(nr);
    const n = newBy.get(nr);
    if (!o && n) {
      roundDiffs.push({ rundenNr: nr, changeType: "added" });
      continue;
    }
    if (o && !n) {
      roundDiffs.push({ rundenNr: nr, changeType: "removed" });
      continue;
    }
    const oc = new Map(o!.matches.map((m) => [m.court, m]));
    const nc = new Map(n!.matches.map((m) => [m.court, m]));
    const courtDiffs: CourtDiff[] = [];
    for (const court of [...new Set([...oc.keys(), ...nc.keys()])].sort((a, b) => a - b)) {
      const before = oc.get(court);
      const after = nc.get(court);
      const os = before ? playersOfMatch(before) : [];
      const ns = after ? playersOfMatch(after) : [];
      if (os.join(",") === ns.join(",") && before?.start === after?.start) continue;
      courtDiffs.push({ court, before, after, changeDescription: describeChange(os.filter((p) => !ns.includes(p)), ns.filter((p) => !os.includes(p)), names) || "neu gemischt" });
    }
    if (courtDiffs.length) roundDiffs.push({ rundenNr: nr, changeType: "modified", courtDiffs });
  }
  return { firstAffectedRoundNr: firstAffected, roundDiffs };
}

/**
 * Ab welcher Runde je Gruppe neu geplant werden darf: nie vor einer Runde mit Ergebnis.
 * Mit nowMin (Minuten seit Mitternacht am Turniertag) bleiben auch Runden, die schon begonnen haben.
 */
export function defaultReplanFrom(plan: Plan, results: Ergebnisse, gruppeId: string, nowMin?: number | null): number {
  const st = getGroupStatus(plan, results, gruppeId);
  let from = Math.max(st.currentRound, st.lastRoundWithResult + 1);
  if (nowMin != null) {
    for (const r of plan.groups[gruppeId]?.rounds ?? []) if (r.start <= nowMin) from = Math.max(from, r.rundenNr + 1);
  }
  return from;
}

export interface ReplanResult {
  plan: Plan;
  diffs: Record<string, GroupDiff>;
}

export function replan(rawConfig: TurnierConfig, plan: Plan, fromRoundNrByGroup: Record<string, number>, names: Record<string, string> = {}): ReplanResult {
  const config = completeConfig(rawConfig);
  const oldRounds: Record<string, Runde[]> = {};
  for (const g of config.gruppen) oldRounds[g.id] = plan.groups[g.id]?.rounds ?? [];

  const frozenUntil: Record<string, number> = {};
  for (const g of config.gruppen) frozenUntil[g.id] = (fromRoundNrByGroup[g.id] ?? 1) - 1;

  const frozenThroughTime = (gid: string): number | null => {
    const until = frozenUntil[gid]!;
    if (until <= 0) return null;
    const r = oldRounds[gid]!.find((x) => x.rundenNr === until);
    return r ? r.ende : null;
  };

  // Gruppen in einem gemeinsamen Zeitfenster hängen zusammen: Eingefroren wird bis zum spätesten Wunsch.
  const tsFreeze: Record<string, number | null> = {};
  for (const t of config.timeslots) {
    let max: number | null = null;
    for (const gid of t.gruppen) {
      const time = frozenThroughTime(gid);
      if (time != null) max = max == null ? time : Math.max(max, time);
    }
    tsFreeze[t.id] = max;
  }

  const frozenByGroup: Record<string, Frozen> = {};
  for (const g of config.gruppen) {
    const frozenRounds = oldRounds[g.id]!.filter((r) => {
      const ft = tsFreeze[tsOfRound(r)];
      return ft != null && r.ende <= ft;
    });
    frozenByGroup[g.id] = { frozenUntilRoundNr: frozenRounds.length ? Math.max(...frozenRounds.map((r) => r.rundenNr)) : 0, frozenRounds };
  }

  const newPlan = generatePlanFromFrozenState(config, config.meta.seed, frozenByGroup);
  const diffs: Record<string, GroupDiff> = {};
  for (const g of config.gruppen) diffs[g.id] = computeDiff(oldRounds[g.id]!, newPlan.groups[g.id]!.rounds, frozenByGroup[g.id]!.frozenUntilRoundNr + 1, names);
  return { plan: newPlan, diffs };
}

export function playerNames(config: TurnierConfig): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of config.gruppen) for (const p of g.spieler) out[p.id] = p.name;
  return out;
}

// ---------------------------------------------------------------------------
// Zeitplan verschieben oder Matches verkürzen (§7.3)
// ---------------------------------------------------------------------------

export interface ShiftPreview {
  ok: boolean;
  config: TurnierConfig;
  plan: Plan;
  conflicts: { overrunsEnde: boolean; roundsDropped: number };
}

/** Noch nicht begonnene Runden um offsetMin verschieben (ab der frühesten Startrunde). */
export function shiftSchedule(config: TurnierConfig, plan: Plan, offsetMin: number, fromRoundNrByGroup: Record<string, number>): ShiftPreview {
  const shifted = deepClone(config);
  const starts = Object.entries(fromRoundNrByGroup).map(([g, nr]) => plan.groups[g]?.rounds.find((r) => r.rundenNr === nr)?.start ?? config.zeit.ende);
  const cutoff = starts.length ? Math.min(...starts) : config.zeit.ende;
  for (const t of shifted.timeslots) {
    if (t.bis > cutoff) {
      t.von = Math.max(t.von, cutoff) + offsetMin;
      t.bis += offsetMin;
    }
  }
  for (const b of shifted.blockierte_fenster) {
    if (b.von >= cutoff) {
      b.von += offsetMin;
      b.bis += offsetMin;
    }
  }
  const overrunsEnde = shifted.timeslots.some((t) => t.bis > shifted.zeit.ende);
  if (overrunsEnde) shifted.zeit.ende = Math.max(...shifted.timeslots.map((t) => t.bis));
  const res = replan(shifted, plan, fromRoundNrByGroup);
  const count = (p: Plan) => Object.values(p.groups).reduce((s, g) => s + g.rounds.length, 0);
  const roundsDropped = Math.max(0, count(plan) - count(res.plan));
  return { ok: roundsDropped === 0, config: shifted, plan: res.plan, conflicts: { overrunsEnde, roundsDropped } };
}

/** Restliche Matches mit neuer Matchdauer planen. */
export function shortenMatches(config: TurnierConfig, plan: Plan, newMatchdauer: number, fromRoundNrByGroup: Record<string, number>): { config: TurnierConfig; plan: Plan } {
  const short = deepClone(config);
  short.zeit.matchdauer_min = newMatchdauer;
  return { config: short, plan: replan(short, plan, fromRoundNrByGroup).plan };
}

export function playerById(config: TurnierConfig): Record<string, Spieler & { gruppeId: string }> {
  const out: Record<string, Spieler & { gruppeId: string }> = {};
  for (const g of config.gruppen) for (const p of g.spieler) out[p.id] = { ...p, gruppeId: g.id };
  return out;
}
