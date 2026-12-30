import { assistsFromTally, type Assist } from "./assists";
import { kindOf } from "./scorers";
import type { TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

export type Side = "us" | "opp";
export type Kind = "three" | "two" | "ft";
export const KINDS: { key: Kind; label: string; one: string; color: string }[] = [
  { key: "two", label: "Twos", one: "two", color: "#199e70" },
  { key: "three", label: "Threes", one: "three", color: "#9085e9" },
  { key: "ft", label: "Free throws", one: "free throw", color: "#c98500" },
];

/** One score, from the film or from the Tally. */
export type Score = {
  game: string; side: Side; jersey: string | null; label: string | null; points: number; kind: Kind;
  period: number; /** How far into the quarter, 0 to 1. */ at: number; assist: Assist | null;
};

const QUARTER_S = 480;
const nameTag = (jersey: string, name?: string | null) => `#${jersey} ${name && name !== `#${jersey}` ? name : ""}`.trim();

/** Scores found on film, in film order. An and-one is a two and a free throw. */
function fromFilm(events: ClipEvent[], plays: TallyEventRow[]): Score[] {
  const list = events.filter((e) => (e.type === "made_fg" || e.type === "ft_made") && !e.extra?.rejected && e.side && (e.points ?? 0) > 0)
    .sort((a, b) => Number(a.t_event_s ?? a.t_start_s) - Number(b.t_event_s ?? b.t_start_s));
  // Where the coach hasn't said, the Tally's assists count, on a side it kept them for.
  const tally = assistsFromTally(list, plays), kept = new Set(plays.filter((p) => p.type === "ast").map((p) => p.side));
  const passed = (e: ClipEvent): Assist | null => {
    if (e.extra?.assist) return e.extra.assist;
    const j = tally.get(e.id), name = plays.find((p) => p.side === e.side && p.jersey === j && p.player_name)?.player_name;
    return j ? { jersey: j, label: nameTag(j, name) } : kept.has(e.side!) ? "none" : null;
  };
  const t = (e: ClipEvent) => Number(e.t_event_s ?? e.t_start_s);
  const span = new Map<number, [number, number]>();
  for (const e of list) {
    const p = e.period ?? 1, s = span.get(p);
    span.set(p, s ? [Math.min(s[0], t(e)), Math.max(s[1], t(e))] : [t(e), t(e)]);
  }
  return list.flatMap((e) => {
    const period = e.period ?? 1, [a, b] = span.get(period)!, k = kindOf(e);
    const base = {
      game: e.game_id, side: e.side!, jersey: e.confirmed_at ? e.jersey_read : null, label: e.confirmed_at ? e.extra?.scorer_label ?? null : null,
      period, at: 0.05 + 0.9 * (b > a ? (t(e) - a) / (b - a) : 0.5),
    };
    if (e.extra?.play === "and_one") return [{ ...base, points: 2, kind: "two" as const, assist: passed(e) }, { ...base, points: e.points! - 2, kind: "ft" as const, assist: null }];
    return [{ ...base, points: e.points!, kind: k === "ft" ? "ft" as const : k === "fg3" ? "three" as const : "two" as const, assist: k === "ft" ? null : passed(e) }];
  });
}

const TALLY: Record<string, [Kind, number]> = { rimMake: ["two", 2], midMake: ["two", 2], threeMake: ["three", 3], ftMake: ["ft", 1] };

function fromTally(game: string, plays: TallyEventRow[]): Score[] {
  const log = [...plays].sort((a, b) => a.seq - b.seq);
  const who = (p: TallyEventRow) => (p.jersey ? nameTag(p.jersey, p.player_name) : null);
  const tracksAssists = (side: Side) => log.some((p) => p.type === "ast" && p.side === side);
  let last = 0;
  return log.flatMap((p, i) => {
    const hit = TALLY[p.type];
    if (!hit) return [];
    const period = p.period ?? 1, ot = period > 4 ? 240 : QUARTER_S;
    const at = p.clock_s != null ? Math.min(1, Math.max(0, 1 - p.clock_s / ot)) : last;
    last = at;
    const ast = hit[0] === "ft" ? undefined : log.slice(i + 1, i + 3).find((q) => q.type === "ast" && q.side === p.side && q.jersey && q.jersey !== p.jersey);
    return [{ game, side: p.side, jersey: p.jersey, label: who(p), points: hit[1], kind: hit[0], period, at,
      assist: ast ? { jersey: ast.jersey!, label: who(ast)! } : hit[0] !== "ft" && tracksAssists(p.side) ? "none" as const : null }];
  });
}

const sum = (l: Score[]) => l.reduce((n, s) => n + s.points, 0);

/** A game's scores from whichever of the film and the Tally is closer to the final score. The film wins a tie: the coach has checked it. */
export function scoresOf(game: { id: string; our_score: number | null; opp_score: number | null }, events: ClipEvent[], plays: TallyEventRow[]) {
  const film = fromFilm(events, plays), tally = fromTally(game.id, plays);
  if (!film.length || !tally.length) return film.length ? { scores: film, from: "film" as const } : { scores: tally, from: "tally" as const };
  // Each team on its own: a reversed 53-56 adds up to the same total as the right 56-53. With no final score, the fuller one wins.
  const { our_score: us, opp_score: opp } = game;
  const points = (l: Score[], side: Side) => sum(l.filter((s) => s.side === side));
  const off = (l: Score[]) => (us != null && opp != null ? Math.abs(points(l, "us") - us) + Math.abs(points(l, "opp") - opp) : -sum(l));
  return off(film) <= off(tally) ? { scores: film, from: "film" as const } : { scores: tally, from: "tally" as const };
}

export type FlowPoint = { x: number; us: number; opp: number; by: Score | null };
/** The running score, one step per basket. x is in quarters. */
export function flowOf(scores: Score[]): FlowPoint[] {
  const out: FlowPoint[] = [{ x: 0, us: 0, opp: 0, by: null }];
  for (const s of [...scores].sort((a, b) => a.period - b.period || a.at - b.at)) {
    const p = out.at(-1)!;
    out.push({ x: Math.max(p.x, s.period - 1 + s.at), us: p.us + (s.side === "us" ? s.points : 0), opp: p.opp + (s.side === "opp" ? s.points : 0), by: s });
  }
  return out;
}

export const quarterName = (p: number) => (p > 5 ? `OT${p - 4}` : p === 5 ? "OT" : `Q${p}`);

/** Points in each quarter, for both sides. */
export function byQuarter(scores: Score[]) {
  const last = Math.max(4, ...scores.map((s) => s.period));
  return Array.from({ length: last }, (_, i) => {
    const q = scores.filter((s) => s.period === i + 1);
    return { period: i + 1, us: sum(q.filter((s) => s.side === "us")), opp: sum(q.filter((s) => s.side === "opp")) };
  });
}

export type Mix = Record<Kind, number> & { total: number };
export function mixOf(scores: Score[]): Mix {
  const m: Mix = { two: 0, three: 0, ft: 0, total: 0 };
  for (const s of scores) { m[s.kind] += s.points; m.total += s.points; }
  return m;
}

export type Scorer = { key: string; label: string; mix: Mix; games: number };
/** Points by player, most first. Scores nobody has a name for come last. */
export function topScorers(scores: Score[]): Scorer[] {
  const by = new Map<string, Score[]>();
  for (const s of scores) by.set(s.jersey ?? "", [...(by.get(s.jersey ?? "") ?? []), s]);
  return [...by].map(([jersey, list]) => ({
    key: jersey, label: jersey ? list.map((s) => s.label ?? "").sort((a, b) => b.length - a.length)[0] || `#${jersey}` : "No scorer picked",
    mix: mixOf(list), games: new Set(list.map((s) => s.game)).size,
  })).sort((a, b) => Number(!a.key) - Number(!b.key) || b.mix.total - a.mix.total);
}

/** Who passes to whom, and how many field goals have been looked at for an assist. */
export function assistsOf(scores: Score[]) {
  const fgs = scores.filter((s) => s.kind !== "ft"), seen = fgs.filter((s) => s.assist), helped = seen.filter((s) => s.assist !== "none");
  const pairs = new Map<string, { from: string; to: string; n: number }>(), from = new Map<string, { label: string; n: number }>();
  for (const s of helped) {
    const a = s.assist as Exclude<Assist, "none">, to = s.label ?? "someone";
    const p = pairs.get(`${a.jersey}>${s.jersey}`) ?? { from: a.label, to, n: 0 }, f = from.get(a.jersey) ?? { label: a.label, n: 0 };
    p.n++; f.n++;
    pairs.set(`${a.jersey}>${s.jersey}`, p); from.set(a.jersey, f);
  }
  const most = <T extends { n: number }>(m: Map<string, T>) => [...m.values()].sort((a, b) => b.n - a.n);
  return { fgs: fgs.length, seen: seen.length, helped: helped.length, pairs: most(pairs), passers: most(from) };
}

/** The longest stretch of points a side scored with none for the other. */
export function longestRun(scores: Score[], side: Side) {
  let best = { points: 0, period: 1 }, now = { points: 0, period: 1 };
  for (const s of [...scores].sort((a, b) => a.period - b.period || a.at - b.at)) {
    if (s.side !== side) { now = { points: 0, period: 1 }; continue; }
    now = now.points ? { ...now, points: now.points + s.points } : { points: s.points, period: s.period };
    if (now.points > best.points) best = now;
  }
  return best;
}

const pct = (n: number, of: number) => Math.round((n / of) * 100);

/** A few plain facts about one side, each with the number behind it. */
export function standouts(all: Score[], side: Side): string[] {
  const mine = all.filter((s) => s.side === side), total = sum(mine), games = new Set(all.map((s) => s.game)).size;
  if (total < 15) return [];
  const out: string[] = [], mix = mixOf(mine), named = topScorers(mine).filter((p) => p.key);
  if (sum(mine.filter((s) => s.jersey)) >= total * 0.8 && named.length > 3) {
    const [a] = named, three = named.slice(0, 3);
    out.push(`${a.label} scored ${a.mix.total} of the ${total} points (${pct(a.mix.total, total)}%). The top three scored ${pct(three.reduce((n, p) => n + p.mix.total, 0), total)}%.`);
  }
  if (mix.three >= total * 0.33) out.push(`A lot of threes: ${mix.three / 3} made, ${pct(mix.three, total)}% of the points.`);
  else if (mix.three <= total * 0.12) out.push(`Few threes: ${mix.three / 3} made, ${pct(mix.three, total)}% of the points.`);
  if (mix.ft >= total * 0.22) out.push(`${mix.ft} points at the free throw line, ${pct(mix.ft, total)}% of the points.`);
  const q = byQuarter(all).map((x) => ({ ...x, d: side === "us" ? x.us - x.opp : x.opp - x.us })).filter((x) => x.us + x.opp > 0);
  if (sum(all.filter((s) => s.side !== side)) > 0 && q.length > 1) {
    const [hi, lo] = [[...q].sort((a, b) => b.d - a.d)[0], [...q].sort((a, b) => a.d - b.d)[0]];
    const score = (x: typeof hi) => (side === "us" ? `${x.us}-${x.opp}` : `${x.opp}-${x.us}`), when = games > 1 ? " over these games" : "";
    if (hi.d >= 4) out.push(`Best quarter: ${quarterName(hi.period)}, ${score(hi)}${when}.`);
    if (lo.d <= -4) out.push(`Worst quarter: ${quarterName(lo.period)}, ${score(lo)}${when}.`);
  }
  const runs = [...new Set(all.map((s) => s.game))].map((g) => longestRun(all.filter((s) => s.game === g), side)).sort((a, b) => b.points - a.points);
  if (runs[0]?.points >= 7 && all.some((s) => s.side !== side)) out.push(`Longest run: ${runs[0].points}-0, starting in ${quarterName(runs[0].period)}.`);
  const a = assistsOf(mine);
  if (a.fgs >= 5 && a.seen >= a.fgs * 0.8) out.push(`${a.helped} of ${a.seen} made field goals came off a pass${a.passers[0]?.n > 1 ? `. ${a.passers[0].label} had ${a.passers[0].n} of the assists` : ""}.`);
  return out;
}
