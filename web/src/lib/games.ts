import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameInfo } from "@/components/GameCard";
import { seasonFor, today } from "./season";

export type ListedGame = GameInfo & { season: string; clips: number };

/** All of a team's games, newest first, with how many clips each has (missed shots aside, so the count stays the baskets). */
export async function loadGames(supabase: SupabaseClient, teamId: string): Promise<ListedGame[]> {
  const { data, error } = await supabase.from("games").select("*, events(count)").eq("team_id", teamId)
    .not("events.type", "in", "(missed_fg,ft_missed)").order("game_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(({ events, ...g }) => ({ ...(g as GameInfo & { season: string }), clips: (events as { count: number }[])[0]?.count ?? 0 }));
}

export const isScouting = (g: { kind: string }) => g.kind === "scouting";
const hasScore = (g: GameInfo) => g.our_score != null && g.opp_score != null;

/** A game that hasn't been played: today or later, with no score and no film. */
export const isUpcoming = (g: ListedGame, now = today()) => !isScouting(g) && g.game_date >= now && !hasScore(g) && !g.clips;

/** This season, or the last one with games once a new one has started without any. */
export function currentSeason(games: { season: string }[]) {
  const now = seasonFor(today());
  const seasons = games.map((g) => g.season).sort();
  return seasons.includes(now) ? now : seasons.at(-1) ?? now;
}
