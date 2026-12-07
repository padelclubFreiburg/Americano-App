/**
 * Rangliste (§9). Spielen alle gleich viele Runden: Gesamtpunkte → Differenz → Siege.
 * Sonst nach Punktequote (eigene Punkte / alle Punkte je Match, gemittelt) → Siegquote.
 * Danach direkter Vergleich, zuletzt das Los (deterministisch aus dem Seed).
 */
import { playersOfMatch, resultFor } from "./plan";
import type { Ergebnis, Ergebnisse, Match, Plan, TurnierConfig } from "./types";
import { lotValue } from "./util";

export type RankingMode = "punkte" | "quote";

interface ScoringStats {
  punkte_fuer: number;
  punkte_gegen: number;
  matches_won: number;
  matches_lost: number;
  matches_drawn: number;
  rounds_played: number;
}

export interface RankingRow {
  playerId: string;
  name: string;
  rang: number;
  punkte_fuer: number;
  punkte_gegen: number;
  differenz: number;
  matches_won: number;
  matches_lost: number;
  matches_drawn: number;
  rounds_played: number;
  punktequote: number | null;
  siegquote: number | null;
  entschiedenDurch: string | null;
}

export interface Ranking {
  rows: RankingRow[];
  vorlaeufig: boolean;
  mode: RankingMode;
  modePinned: boolean;
  spanne: number;
  primaryCriterion: string;
  modeReason: string | null;
  ausserWertung: { playerId: string; name: string; reason: string }[];
}

function groupMatches(plan: Plan, gruppeId: string): Match[] {
  return (plan.groups[gruppeId]?.rounds ?? []).flatMap((r) => r.matches);
}

function played(plan: Plan, results: Ergebnisse, gruppeId: string): { match: Match; result: Ergebnis }[] {
  const out: { match: Match; result: Ergebnis }[] = [];
  for (const m of groupMatches(plan, gruppeId)) {
    const r = resultFor(results, m);
    if (r) out.push({ match: m, result: r });
  }
  return out;
}

function deriveScoringStats(config: TurnierConfig, plan: Plan, results: Ergebnisse, gruppeId: string): Record<string, ScoringStats> {
  const stats: Record<string, ScoringStats> = {};
  const group = config.gruppen.find((g) => g.id === gruppeId);
  for (const p of group?.spieler ?? []) stats[p.id] = { punkte_fuer: 0, punkte_gegen: 0, matches_won: 0, matches_lost: 0, matches_drawn: 0, rounds_played: 0 };
  const add = (p: string, own: number, opp: number) => {
    const s = (stats[p] ??= { punkte_fuer: 0, punkte_gegen: 0, matches_won: 0, matches_lost: 0, matches_drawn: 0, rounds_played: 0 });
    s.punkte_fuer += own;
    s.punkte_gegen += opp;
    s.rounds_played += 1;
    if (own > opp) s.matches_won++;
    else if (own < opp) s.matches_lost++;
    else s.matches_drawn++;
  };
  for (const { match, result } of played(plan, results, gruppeId)) {
    for (const p of match.team1) add(p, result.team1, result.team2);
    for (const p of match.team2) add(p, result.team2, result.team1);
  }
  return stats;
}

function punktequote(list: { match: Match; result: Ergebnis }[], playerId: string): number | null {
  const mine = list.filter(({ match, result }) => playersOfMatch(match).includes(playerId) && result.team1 + result.team2 > 0);
  if (mine.length === 0) return null;
  let sum = 0;
  for (const { match, result } of mine) {
    const t1 = match.team1.includes(playerId);
    const own = t1 ? result.team1 : result.team2;
    const opp = t1 ? result.team2 : result.team1;
    sum += own / (own + opp);
  }
  return sum / mine.length;
}

function siegquote(s: ScoringStats): number | null {
  const n = s.matches_won + s.matches_lost + s.matches_drawn;
  return n === 0 ? null : s.matches_won / n;
}

/** Bilanz der Gleichstehenden in Matches gegeneinander (Partner:innen zählen nicht). */
function miniTableBalance(list: { match: Match; result: Ergebnis }[], tied: string[]): Record<string, number> {
  const balance: Record<string, number> = {};
  for (const p of tied) balance[p] = 0;
  for (const { match, result } of list) {
    for (const x of tied) {
      for (const y of tied) {
        if (x >= y) continue;
        const xT1 = match.team1.includes(x);
        const xT2 = match.team2.includes(x);
        const yT1 = match.team1.includes(y);
        const yT2 = match.team2.includes(y);
        if (!((xT1 && yT2) || (xT2 && yT1))) continue;
        const xPts = xT1 ? result.team1 : result.team2;
        const yPts = yT1 ? result.team1 : result.team2;
        balance[x]! += xPts - yPts;
        balance[y]! += yPts - xPts;
      }
    }
  }
  return balance;
}

function partitionByKey(cluster: string[], key: (p: string) => number): string[][] {
  const withKeys = cluster.map((p) => ({ p, k: key(p) })).sort((a, b) => b.k - a.k);
  const groups: { k: number; players: string[] }[] = [];
  for (const item of withKeys) {
    const last = groups[groups.length - 1];
    if (last && last.k === item.k) last.players.push(item.p);
    else groups.push({ k: item.k, players: [item.p] });
  }
  return groups.map((g) => g.players);
}

/** Wie viele Runden die Personen einer Gruppe spielen (geplant), und die Spanne dazwischen. */
export function computeSpanne(config: TurnierConfig, plan: Plan, gruppeId: string, minRounds = config.scoring.mindest_runden_wertung) {
  const group = config.gruppen.find((g) => g.id === gruppeId);
  const geplant: Record<string, number> = {};
  for (const p of group?.spieler ?? []) geplant[p.id] = 0;
  for (const r of plan.groups[gruppeId]?.rounds ?? []) for (const m of r.matches) for (const p of playersOfMatch(m)) geplant[p] = (geplant[p] ?? 0) + 1;
  const counts = (group?.spieler ?? []).map((p) => geplant[p.id] ?? 0).filter((n) => n >= minRounds);
  const spanne = counts.length ? Math.max(...counts) - Math.min(...counts) : 0;
  return { spanne, geplanteRundenByPlayer: geplant };
}

export function computeRanking(config: TurnierConfig, plan: Plan, results: Ergebnisse, gruppeId: string, pinnedMode?: RankingMode | null): Ranking {
  const group = config.gruppen.find((g) => g.id === gruppeId);
  const names: Record<string, string> = {};
  for (const p of group?.spieler ?? []) names[p.id] = p.name;
  const stats = deriveScoringStats(config, plan, results, gruppeId);
  const list = played(plan, results, gruppeId);
  const { spanne } = computeSpanne(config, plan, gruppeId);
  const mode: RankingMode = pinnedMode ?? (spanne === 0 ? "punkte" : "quote");
  const minRounds = config.scoring.mindest_runden_wertung;

  const allIds = (group?.spieler ?? []).map((p) => p.id);
  // Mindestrunden gelten erst, wenn alle Runden gespielt sind; vorher steht jede Person in der Liste.
  const anyOffen = groupMatches(plan, gruppeId).some((m) => !resultFor(results, m));
  const plannedOf = computeSpanne(config, plan, gruppeId, 0).geplanteRundenByPlayer;
  const excluded = new Set(allIds.filter((id) => (anyOffen ? plannedOf[id]! : stats[id]!.rounds_played) < minRounds));
  const inRanking = allIds.filter((id) => !excluded.has(id));
  const ausserWertung = [...excluded].map((id) => ({
    playerId: id,
    name: names[id] ?? id,
    reason: `${anyOffen ? plannedOf[id] : stats[id]!.rounds_played} Runde(n), mindestens ${minRounds} für die Wertung`,
  }));

  const quote = (p: string) => punktequote(list, p) ?? -Infinity;
  const chain: { name: string; key: (p: string) => number }[] =
    mode === "punkte"
      ? [
          { name: "Gesamtpunkte", key: (p) => stats[p]!.punkte_fuer },
          { name: "Punktedifferenz", key: (p) => stats[p]!.punkte_fuer - stats[p]!.punkte_gegen },
          { name: "Gewonnene Matches", key: (p) => stats[p]!.matches_won },
        ]
      : [
          { name: "Punktequote", key: quote },
          { name: "Siegquote", key: (p) => siegquote(stats[p]!) ?? -Infinity },
        ];

  const decided: Record<string, string> = {};
  const mark = (before: string[], split: string[][], crit: string) => {
    if (split.length <= 1) return;
    for (const sub of split) if (sub.length < before.length) for (const p of sub) decided[p] ??= crit;
  };

  let clusters: string[][] = [inRanking];
  for (const c of chain) {
    const next: string[][] = [];
    for (const cl of clusters) {
      if (cl.length <= 1) {
        next.push(cl);
        continue;
      }
      const split = partitionByKey(cl, c.key);
      mark(cl, split, c.name);
      next.push(...split);
    }
    clusters = next;
  }
  // Ohne Ergebnisse gibt es nichts zu entscheiden: Reihenfolge nach Namen statt Los.
  const anyResult = list.length > 0;
  const finalClusters: string[][] = [];
  for (const cl of clusters) {
    if (cl.length <= 1) {
      finalClusters.push(cl);
      continue;
    }
    if (!anyResult) {
      finalClusters.push(...cl.slice().sort((a, b) => (names[a] ?? a).localeCompare(names[b] ?? b, "de")).map((p) => [p]));
      continue;
    }
    const bal = miniTableBalance(list, cl);
    const h2h = partitionByKey(cl, (p) => bal[p]!);
    mark(cl, h2h, "Direkter Vergleich");
    for (const sub of h2h) {
      if (sub.length <= 1) {
        finalClusters.push(sub);
        continue;
      }
      const lot = sub.slice().sort((a, b) => lotValue(config.meta.seed, a) - lotValue(config.meta.seed, b)).map((p) => [p]);
      mark(sub, lot, "Los");
      finalClusters.push(...lot);
    }
  }

  const ordered = finalClusters.flat();
  const rows: RankingRow[] = ordered.map((id, idx) => {
    const s = stats[id]!;
    return {
      playerId: id,
      name: names[id] ?? id,
      rang: idx + 1,
      punkte_fuer: s.punkte_fuer,
      punkte_gegen: s.punkte_gegen,
      differenz: s.punkte_fuer - s.punkte_gegen,
      matches_won: s.matches_won,
      matches_lost: s.matches_lost,
      matches_drawn: s.matches_drawn,
      rounds_played: s.rounds_played,
      punktequote: punktequote(list, id),
      siegquote: siegquote(s),
      entschiedenDurch: anyResult ? (decided[id] ?? null) : null,
    };
  });
  return {
    rows,
    vorlaeufig: anyOffen,
    mode,
    modePinned: !!pinnedMode,
    spanne,
    primaryCriterion: chain[0]!.name,
    modeReason: mode === "quote" ? "Gewertet wird nach Punktequote, weil nicht alle gleich viele Runden spielen." : null,
    ausserWertung,
  };
}

/** Plausibilität: Median der Punktesumme je Match (für Warnungen bei Tippfehlern). */
export function matchTotalsMedian(results: Ergebnisse): number | null {
  const totals = Object.values(results)
    .map((r) => r.team1 + r.team2)
    .sort((a, b) => a - b);
  if (totals.length === 0) return null;
  const mid = Math.floor(totals.length / 2);
  return totals.length % 2 ? totals[mid]! : (totals[mid - 1]! + totals[mid]!) / 2;
}

export function plausibilityWarnings(config: TurnierConfig, results: Ergebnisse, team1: number, team2: number): string[] {
  const out: string[] = [];
  const max = config.scoring.max_punkte_plausibilitaet;
  if (team1 > max || team2 > max) out.push(`Mehr als ${max} Punkte für ein Team.`);
  const sum = team1 + team2;
  const median = matchTotalsMedian(results);
  if (sum === 0) out.push("0:0 eingetragen.");
  else if (median != null && median > 0 && results && Object.keys(results).length >= 3 && (sum > median * 2 || sum < median / 2)) out.push(`Die Summe ${sum} weicht stark vom Üblichen (${median}) ab.`);
  return out;
}
