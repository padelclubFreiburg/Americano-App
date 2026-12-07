/**
 * Paarungen einer Runde (§6): Pausen fair verteilen, Wiederholungen von Partner:innen und
 * Gegner:innen vermeiden, Courts gleichmäßig wechseln, optional Teams nach Level ausgleichen.
 * Gierige Startlösung, danach lokale Suche mit Tauschzügen. Deterministisch über den Seed.
 */
import type { RoundGeom } from "./geometry";
import type { Match, Runde } from "./types";
import { cmpStr, deepClone, roundRng, seededShuffle, variance, type Rng } from "./util";

export interface PlayerStats {
  partnerCounts: Record<string, number>;
  opponentCounts: Record<string, number>;
  courtCounts: Record<number, number>;
  byeRounds: number[];
  lastRoundWasBye: boolean;
  verfuegbareRunden: number;
  gespielteRunden: number;
}

export type StatsByPlayer = Record<string, PlayerStats>;

export interface SolveOptions {
  /** Level je Person, nur gesetzt wenn der Level-Ausgleich aktiv ist */
  levels?: Record<string, number | null | undefined>;
}

export function emptyPlayerStats(): PlayerStats {
  return { partnerCounts: {}, opponentCounts: {}, courtCounts: {}, byeRounds: [], lastRoundWasBye: false, verfuegbareRunden: 0, gespielteRunden: 0 };
}

export function quoteOf(stats: PlayerStats): number {
  return stats.verfuegbareRunden === 0 ? 0 : stats.gespielteRunden / stats.verfuegbareRunden;
}

type Team = [string, string];
interface Court {
  team1: Team;
  team2: Team;
}
interface Candidate {
  freilos: string[];
  courts: Court[];
}

/** Wer darf pausieren? Die Personen mit der höchsten Spielquote, ganze Gleichstands-Stufen. */
export function eligibleByePool(verfuegbar: string[], stats: StatsByPlayer, freilosCount: number): string[] {
  if (freilosCount <= 0) return [];
  const withQuote = verfuegbar.map((p) => ({ p, q: quoteOf(stats[p]!) }));
  withQuote.sort((a, b) => b.q - a.q || cmpStr(a.p, b.p));
  const tiers: { q: number; players: string[] }[] = [];
  for (const item of withQuote) {
    const last = tiers[tiers.length - 1];
    if (last && last.q === item.q) last.players.push(item.p);
    else tiers.push({ q: item.q, players: [item.p] });
  }
  let pool: string[] = [];
  for (let i = 0; pool.length < freilosCount && i < tiers.length; i++) pool = pool.concat(tiers[i]!.players);
  return pool;
}

function levelDiffCost(t1: Team, t2: Team, opts: SolveOptions): number {
  const lv = opts.levels;
  if (!lv) return 0;
  const vals = [lv[t1[0]], lv[t1[1]], lv[t2[0]], lv[t2[1]]];
  if (vals.some((v) => v == null)) return 0;
  const [a, b, c, d] = vals as number[];
  const diff = a! + b! - (c! + d!);
  return diff * diff;
}

function bestTeamSplit(four: string[], stats: StatsByPlayer, opts: SolveOptions): Court {
  const [a, b, c, d] = four as [string, string, string, string];
  const splits: Court[] = [
    { team1: [a, b], team2: [c, d] },
    { team1: [a, c], team2: [b, d] },
    { team1: [a, d], team2: [b, c] },
  ];
  let best = splits[0]!;
  let bestCost = Infinity;
  for (const s of splits) {
    const c1 = stats[s.team1[0]]!.partnerCounts[s.team1[1]] ?? 0;
    const c2 = stats[s.team2[0]]!.partnerCounts[s.team2[1]] ?? 0;
    const cost = 10 * (c1 * c1 + c2 * c2) + 4 * levelDiffCost(s.team1, s.team2, opts);
    if (cost < bestCost) {
      bestCost = cost;
      best = s;
    }
  }
  return best;
}

function evaluateCost(cand: Candidate, stats: StatsByPlayer, opts: SolveOptions) {
  let partnerCost = 0;
  let opponentCost = 0;
  let levelCost = 0;
  for (const court of cand.courts) {
    const [a, b] = court.team1;
    const [c, d] = court.team2;
    partnerCost += (stats[a]!.partnerCounts[b] ?? 0) ** 2 + (stats[c]!.partnerCounts[d] ?? 0) ** 2;
    for (const [x, y] of [
      [a, c],
      [a, d],
      [b, c],
      [b, d],
    ] as const) {
      opponentCost += (stats[x]!.opponentCounts[y] ?? 0) ** 2;
    }
    levelCost += levelDiffCost(court.team1, court.team2, opts);
  }
  const byeStreakCost = cand.freilos.reduce((s, p) => s + (stats[p]!.lastRoundWasBye ? 1 : 0), 0);
  const load: number[] = [];
  cand.courts.forEach((court, idx) => {
    for (const p of [...court.team1, ...court.team2]) load.push((stats[p]!.courtCounts[idx] ?? 0) + 1);
  });
  return {
    total: 10 * partnerCost + 3 * opponentCost + 2 * byeStreakCost + variance(load) + 4 * levelCost,
    partnerCost,
    opponentCost,
  };
}

function greedyConstruct(verfuegbar: string[], freilosCount: number, stats: StatsByPlayer, rng: Rng, courtsNutzbar: number, opts: SolveOptions): Candidate {
  const pool = eligibleByePool(verfuegbar, stats, freilosCount);
  // Wer zuletzt pausiert hat, soll nicht gleich wieder pausieren: nur innerhalb der Stufen mischen.
  const nonRepeat = pool.filter((p) => !stats[p]!.lastRoundWasBye).sort();
  const repeat = pool.filter((p) => stats[p]!.lastRoundWasBye).sort();
  const ordered = seededShuffle(nonRepeat, rng).concat(seededShuffle(repeat, rng));
  const freilos = ordered.slice(0, freilosCount);
  const freiSet = new Set(freilos);
  const active = seededShuffle(verfuegbar.filter((p) => !freiSet.has(p)).sort(), rng);
  const courts: Court[] = [];
  for (let i = 0; i < courtsNutzbar; i++) courts.push(bestTeamSplit(active.slice(i * 4, i * 4 + 4), stats, opts));
  return { freilos, courts };
}

type Slot = "team1" | "team2";
type Move =
  | { type: "swap-active"; i: number; slotI: Slot; idxI: 0 | 1; j: number; slotJ: Slot; idxJ: 0 | 1 }
  | { type: "swap-bye"; byeIdx: number; ci: number; slot: Slot; idx: 0 | 1 }
  | { type: "swap-within"; ci: number };

const SLOTS: Slot[] = ["team1", "team2"];
const IDX: (0 | 1)[] = [0, 1];

function proposeMove(cand: Candidate, pool: Set<string>, rng: Rng, withinCourt: boolean): Move | null {
  const moves: Move[] = [];
  for (let i = 0; i < cand.courts.length; i++) {
    for (let j = i + 1; j < cand.courts.length; j++) {
      for (const slotI of SLOTS) for (const idxI of IDX) for (const slotJ of SLOTS) for (const idxJ of IDX) moves.push({ type: "swap-active", i, slotI, idxI, j, slotJ, idxJ });
    }
  }
  // Pause tauschen: nur wer zur Pausen-Gruppe gehört, darf in die Pause wechseln.
  cand.freilos.forEach((_, byeIdx) => {
    for (let ci = 0; ci < cand.courts.length; ci++) {
      for (const slot of SLOTS) for (const idx of IDX) if (pool.has(cand.courts[ci]![slot][idx])) moves.push({ type: "swap-bye", byeIdx, ci, slot, idx });
    }
  });
  // Bei einem einzigen Court gibt es sonst keinen Zug, der die Teams neu mischt.
  if (withinCourt) for (let ci = 0; ci < cand.courts.length; ci++) moves.push({ type: "swap-within", ci });
  if (moves.length === 0) return null;
  return moves[Math.floor(rng() * moves.length)]!;
}

function applyMove(cand: Candidate, move: Move): Candidate {
  const next = deepClone(cand);
  if (move.type === "swap-active") {
    const a = next.courts[move.i]![move.slotI][move.idxI];
    next.courts[move.i]![move.slotI][move.idxI] = next.courts[move.j]![move.slotJ][move.idxJ];
    next.courts[move.j]![move.slotJ][move.idxJ] = a;
  } else if (move.type === "swap-bye") {
    const bye = next.freilos[move.byeIdx]!;
    next.freilos[move.byeIdx] = next.courts[move.ci]![move.slot][move.idx];
    next.courts[move.ci]![move.slot][move.idx] = bye;
  } else {
    const c = next.courts[move.ci]!;
    const tmp = c.team1[1];
    c.team1[1] = c.team2[0];
    c.team2[0] = tmp;
  }
  return next;
}

function localSearch(initial: Candidate, stats: StatsByPlayer, pool: string[], rng: Rng, opts: SolveOptions) {
  const maxIter = 2000;
  const noImprovLimit = 200;
  const wallMs = 2000;
  const poolSet = new Set(pool);
  const withinCourt = initial.courts.length === 1 || !!opts.levels;
  let best = initial;
  let bestInfo = evaluateCost(best, stats, opts);
  let since = 0;
  let iterations = 0;
  let timeLimitHit = false;
  const t0 = Date.now();
  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    if (Date.now() - t0 > wallMs) {
      timeLimitHit = true;
      break;
    }
    const move = proposeMove(best, poolSet, rng, withinCourt);
    if (!move) break;
    const cand = applyMove(best, move);
    const info = evaluateCost(cand, stats, opts);
    if (info.total < bestInfo.total) {
      best = cand;
      bestInfo = info;
      since = 0;
    } else if (++since >= noImprovLimit) break;
  }
  return { plan: best, iterations, timeLimitHit, info: bestInfo };
}

/** Zählt eine (geplante oder gespielte) Runde in die Statistik ein. */
export function applyRoundToStats(stats: StatsByPlayer, round: Pick<Runde, "verfuegbar" | "freilos" | "matches" | "rundenNr">): StatsByPlayer {
  for (const p of round.verfuegbar) {
    stats[p] ??= emptyPlayerStats();
    stats[p].verfuegbareRunden += 1;
  }
  round.matches.forEach((m, courtIdx) => {
    for (const p of [...m.team1, ...m.team2]) {
      const s = (stats[p] ??= emptyPlayerStats());
      s.gespielteRunden += 1;
      s.lastRoundWasBye = false;
      s.courtCounts[courtIdx] = (s.courtCounts[courtIdx] ?? 0) + 1;
    }
    for (const [x, y] of [m.team1, m.team2]) {
      stats[x]!.partnerCounts[y] = (stats[x]!.partnerCounts[y] ?? 0) + 1;
      stats[y]!.partnerCounts[x] = (stats[y]!.partnerCounts[x] ?? 0) + 1;
    }
    for (const x of m.team1) {
      for (const y of m.team2) {
        stats[x]!.opponentCounts[y] = (stats[x]!.opponentCounts[y] ?? 0) + 1;
        stats[y]!.opponentCounts[x] = (stats[y]!.opponentCounts[x] ?? 0) + 1;
      }
    }
  });
  for (const p of round.freilos) {
    const s = (stats[p] ??= emptyPlayerStats());
    s.byeRounds.push(round.rundenNr);
    s.lastRoundWasBye = true;
  }
  return stats;
}

export function computeStatsAsOf(rounds: readonly Runde[]): StatsByPlayer {
  const stats: StatsByPlayer = {};
  for (const r of rounds) applyRoundToStats(stats, r);
  return stats;
}

export function solveRound(
  gruppeId: string,
  rundenNr: number,
  assignedCourts: number[],
  geom: RoundGeom,
  verfuegbarIds: string[],
  stats: StatsByPlayer,
  seed: number,
  opts: SolveOptions = {},
): Runde {
  const verfuegbar = verfuegbarIds.slice().sort();
  const courtsNutzbar = assignedCourts.length;
  const aktive = 4 * courtsNutzbar;
  const freilosCount = verfuegbar.length - aktive;
  for (const p of verfuegbar) stats[p] ??= emptyPlayerStats();
  const rng = roundRng(seed, String(gruppeId), rundenNr);
  const pool = eligibleByePool(verfuegbar, stats, freilosCount);
  const initial = greedyConstruct(verfuegbar, freilosCount, stats, rng, courtsNutzbar, opts);
  const solved = localSearch(initial, stats, pool, rng, opts);
  const matches: Match[] = solved.plan.courts.map((c, idx) => {
    const court = assignedCourts[idx]!;
    return { match_id: `${gruppeId}_r${rundenNr}_c${court}`, gruppeId, rundenNr, court, team1: c.team1, team2: c.team2, start: geom.start, ende: geom.ende };
  });
  const round: Runde = {
    id: `${gruppeId}_r${rundenNr}`,
    gruppeId,
    rundenNr,
    subWindowId: geom.subWindowId,
    start: geom.start,
    ende: geom.ende,
    verfuegbar,
    courtsNutzbar,
    aktive,
    freilos: solved.plan.freilos.slice().sort(),
    matches,
    meta: { iterations: solved.iterations, timeLimitHit: solved.timeLimitHit, unavoidableRepeatNote: solved.info.partnerCost > 0 || solved.info.opponentCost > 0 },
  };
  applyRoundToStats(stats, round);
  return round;
}
