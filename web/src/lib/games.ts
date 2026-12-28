import type { SupabaseClient } from "@supabase/supabase-js";
import type { Basket } from "./baskets";
import type { GameRowData } from "@/components/GameRow";
import { seasonFor, today } from "./season";

export type ListedGame = GameRowData & { season: string; clips: number };

/** All of a team's games, newest first, with how many clips each has (missed shots aside, so the count stays the baskets). */
export async function loadGames(supabase: SupabaseClient, teamId: string): Promise<ListedGame[]> {
  const { data, error } = await supabase.from("games").select("*, events(count)").eq("team_id", teamId)
    .not("events.type", "in", "(missed_fg,ft_missed)").order("game_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(({ events, ...g }) => ({ ...(g as GameRowData & { season: string }), clips: (events as { count: number }[])[0]?.count ?? 0 }));
}

export const isScouting = (g: { kind: string }) => g.kind === "scouting";
const hasScore = (g: GameRowData) => g.our_score != null && g.opp_score != null;

/** A game that hasn't been played: today or later, with no score and no film. */
export const isUpcoming = (g: ListedGame, now = today()) => !isScouting(g) && g.game_date >= now && !hasScore(g) && !g.clips;
/** One of our played games with no final score, so it's missing from the record. */
export const needsScore = (g: ListedGame, now = today()) => g.kind === "game" && !hasScore(g) && !isUpcoming(g, now);

/** This season, or the last one with games once a new one has started without any. */
export function currentSeason(games: { season: string }[]) {
  const now = seasonFor(today());
  const seasons = games.map((g) => g.season).sort();
  return seasons.includes(now) ? now : seasons.at(-1) ?? now;
}

export function recordOf(games: ListedGame[]) {
  const played = games.filter((g) => g.kind === "game" && hasScore(g));
  return { w: played.filter((g) => g.our_score! > g.opp_score!).length, l: played.filter((g) => g.our_score! < g.opp_score!).length };
}

/** Per game: baskets with no scorer yet, and the last score the film's scoreboard showed. */
export function basketFacts(baskets: Basket[]) {
  const map = new Map<string, { toCheck: number; score?: { us: number; opp: number } }>();
  for (const e of baskets) {
    const f = map.get(e.game_id) ?? { toCheck: 0 };
    if (!e.confirmed_at) f.toCheck++;
    const us = e.extra?.score_us, opp = e.extra?.score_opp;
    if (us != null && opp != null && us + opp >= (f.score ? f.score.us + f.score.opp : 0)) f.score = { us, opp };
    map.set(e.game_id, f);
  }
  return map;
}
