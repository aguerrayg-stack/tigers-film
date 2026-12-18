import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClipEvent, StatLine } from "./types";

export type GameRef = { id: string; game_date: string; opponent: string; location: string | null; season: string; our_score: number | null; opp_score: number | null };
export type SeasonLine = StatLine & { game_id: string; extra: Record<string, unknown> | null; games: GameRef };
export type SeasonEvent = ClipEvent & { shot_x: number | null; shot_y: number | null; zone: string | null; games: GameRef };

const GAME_COLS = "id, game_date, opponent, location, season, our_score, opp_score";

/** Every box score line and confirmed made basket for a team's season, newest game first. */
export async function loadSeason(supabase: SupabaseClient, teamId: string, season: string) {
  const [{ data: seasons }, { data: lines }, { data: events }] = await Promise.all([
    supabase.from("games").select("season").eq("team_id", teamId),
    supabase.from("player_game_stats").select(`*, games!inner(${GAME_COLS}, team_id)`)
      .eq("games.team_id", teamId).eq("games.season", season),
    supabase.from("events").select(`*, games!inner(${GAME_COLS}, team_id)`)
      .eq("games.team_id", teamId).eq("games.season", season)
      .eq("type", "made_fg").not("confirmed_at", "is", null),
  ]);
  const all = (lines ?? []) as SeasonLine[];
  all.sort((a, b) => b.games.game_date.localeCompare(a.games.game_date));
  return {
    seasons: [...new Set((seasons ?? []).map((s) => s.season as string))].sort().reverse(),
    lines: all,
    events: (events ?? []) as SeasonEvent[],
  };
}

/** Lines grouped by game, newest first. */
export function byGame(lines: SeasonLine[]) {
  const map = new Map<string, { game: GameRef; lines: SeasonLine[] }>();
  for (const l of lines) {
    const g = map.get(l.game_id) ?? { game: l.games, lines: [] };
    g.lines.push(l);
    map.set(l.game_id, g);
  }
  return [...map.values()].sort((a, b) => b.game.game_date.localeCompare(a.game.game_date));
}
