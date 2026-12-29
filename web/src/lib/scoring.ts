import type { ClipEvent } from "./types";

/** The score right after one basket or free throw. `at`: film seconds. `x`: place along the game, 0 to 1. */
export type ScorePoint = { id: string; at: number; x: number; period: number | null; side: "us" | "opp" | null; us: number; opp: number };

const filmTime = (e: ClipEvent) => e.t_event_s ?? e.t_start_s;

/**
 * The running score through a game, from its made baskets. Uses the score the film's scoreboard showed, and adds up
 * the points where it showed none. Breaks between quarters take no room, so halftime doesn't look like a dry spell.
 */
export function scoreLine(makes: ClipEvent[]): ScorePoint[] {
  const board = (e: ClipEvent) => (e.extra?.score_us ?? 0) + (e.extra?.score_opp ?? 0);
  const list = makes.filter((e) => !e.extra?.rejected).sort((a, b) => filmTime(a) - filmTime(b) || board(a) - board(b));
  let us = 0, opp = 0, played = 0, period: number | null = null;
  const line = list.map((e, i) => {
    us = e.extra?.score_us ?? us + (e.side === "us" ? e.points ?? 0 : 0);
    opp = e.extra?.score_opp ?? opp + (e.side === "opp" ? e.points ?? 0 : 0);
    const newQuarter = e.period != null && period != null && e.period !== period;
    period = e.period ?? period;
    if (i) played += newQuarter ? 0 : filmTime(e) - filmTime(list[i - 1]);
    return { id: e.id, at: filmTime(e), x: played, period, side: e.side, us, opp };
  });
  return line.map((p) => ({ ...p, x: played ? p.x / played : 0 }));
}

/** The score at a moment of the film: 0-0 until somebody scores. */
export function scoreAt(line: ScorePoint[], film: number) {
  const p = line.findLast((q) => q.at <= film);
  return { us: p?.us ?? 0, opp: p?.opp ?? 0 };
}
