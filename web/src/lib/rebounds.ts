import { matchTally, type TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

type Side = "us" | "opp";
/** Off a missed shot: the shooter's team kept it, the other team got it, or nobody did (out of bounds, foul, steal). */
export type ReboundKind = "off" | "def" | "none";
/** What the coach said. The number is optional: often only the team matters. */
export type Rebound = { kind: ReboundKind; jersey?: string; label?: string };

const other = (s: Side): Side => (s === "us" ? "opp" : "us");
const FG_MISS = new Set(["rimMiss", "midMiss", "threeMiss"]);
const SHOT = /^(rim|mid|three|ft)(Make|Miss)$/;

/** Who has it now: the coach's answer, or else what the film made plain. */
export function reboundOf(e: Pick<ClipEvent, "extra">): Rebound | null {
  if (e.extra?.rebound) return e.extra.rebound;
  return e.extra?.film_rebound ? { kind: e.extra.film_rebound } : null;
}

/** The team that got it. */
export function reboundSide(e: Pick<ClipEvent, "side">, kind: ReboundKind | undefined): Side | null {
  if (!e.side || !kind || kind === "none") return null;
  return kind === "off" ? e.side : other(e.side);
}

/** Missed shots that a rebound can come off. A fouled one leads to free throws instead, unless the coach says otherwise. */
export const canRebound = (e: ClipEvent) => e.type === "missed_fg" && !e.extra?.rejected && (!e.extra?.fouled || !!e.extra.rebound);

/**
 * What the Tally says about the rebound after each missed shot on film. The made baskets line the Tally up
 * with the film, so between two of them the misses are in the same order in both. Only stretches where the
 * Tally and the film have the same number of misses for a team are used: otherwise there is no telling which is which.
 */
export function reboundsFromTally(makes: ClipEvent[], misses: ClipEvent[], plays: TallyEventRow[]) {
  const out = new Map<string, Rebound>();
  if (!plays.some((p) => p.type === "oreb" || p.type === "dreb")) return out;
  const log = [...plays].sort((a, b) => a.seq - b.seq);
  const at = new Map(log.map((p, i) => [p.source_id, i]));
  const film = new Map(makes.map((e) => [e.id, Number(e.t_event_s ?? e.t_start_s)]));
  const joins = [...matchTally(makes, plays, "us"), ...matchTally(makes, plays, "opp")]
    .flatMap((m) => (m.tallyId && at.has(m.tallyId) ? [{ i: at.get(m.tallyId)!, t: film.get(m.eventId)! }] : []))
    .sort((a, b) => a.i - b.i);
  // A basket matched out of order would put misses in the wrong stretch: drop it
  const good = joins.filter((j, n) => joins.every((k, m) => m === n || (k.i < j.i) === (k.t < j.t) || k.i === j.i));
  if (!good.length) return out;
  const ends = [{ i: -1, t: -Infinity }, ...good, { i: log.length, t: Infinity }];
  const shots = misses.filter(canRebound).sort((a, b) => Number(a.t_event_s) - Number(b.t_event_s));
  for (let n = 1; n < ends.length; n++) {
    const [a, b] = [ends[n - 1], ends[n]];
    for (const side of ["us", "opp"] as const) {
      const seen = shots.filter((e) => e.side === side && Number(e.t_event_s) > a.t && Number(e.t_event_s) < b.t);
      const tapped = log.flatMap((p, i) => (i > a.i && i < b.i && p.side === side && FG_MISS.has(p.type) ? [i] : []));
      if (!seen.length || seen.length !== tapped.length) continue;
      seen.forEach((e, k) => out.set(e.id, after(log, tapped[k])));
    }
  }
  return out;
}

/** The rebound tapped after this miss and before the next shot. */
function after(log: TallyEventRow[], miss: number): Rebound {
  for (const p of log.slice(miss + 1, miss + 5)) {
    if (SHOT.test(p.type)) break;
    if (p.type !== "oreb" && p.type !== "dreb") continue;
    const kind = p.type === "oreb" ? "off" : "def";
    if ((p.side === log[miss].side) !== (kind === "off")) break;
    return { kind, ...(p.jersey ? { jersey: p.jersey, label: `#${p.jersey}${p.player_name && !p.player_name.startsWith("#") ? ` ${p.player_name}` : ""}` } : {}) };
  }
  return { kind: "none" };
}

/** Whether the Tally says something else than what is filled in. A number only the Tally has isn't a disagreement. */
export function tallyDiffers(now: Rebound | null, tally: Rebound | undefined): boolean {
  if (!tally) return false;
  if (!now) return tally.kind !== "none";
  return now.kind !== tally.kind || (!!now.jersey && !!tally.jersey && now.jersey !== tally.jersey);
}

/** Rebounds per team off the missed shots on film. */
export function countRebounds(misses: ClipEvent[]) {
  const n = { us: { off: 0, def: 0 }, opp: { off: 0, def: 0 }, open: 0 };
  for (const e of misses.filter(canRebound)) {
    const r = reboundOf(e), side = reboundSide(e, r?.kind);
    if (!r || !e.side) n.open++;
    else if (side && r.kind !== "none") n[side][r.kind]++;
  }
  return n;
}
