import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClipEvent, StatLine } from "./types";
import type { LocShot } from "./shots";

export type GameRef = { id: string; game_date: string; opponent: string; location: string | null; season: string; our_score: number | null; opp_score: number | null };
export type SeasonLine = StatLine & { game_id: string; extra: Record<string, unknown> | null; games: GameRef };
export type SeasonShot = LocShot & { games: GameRef };
export type SeasonEvent = ClipEvent & { shot_x: number | null; shot_y: number | null; zone: string | null; games: GameRef };

const GAME_COLS = "id, game_date, opponent, location, season, our_score, opp_score";

/** Every box score line and confirmed made basket for a team's season, newest game first. */
export async function loadSeason(supabase: SupabaseClient, teamId: string, season: string) {
  const [{ data: seasons }, { data: lines }, { data: events }, located] = await Promise.all([
    supabase.from("games").select("season").eq("team_id", teamId),
    supabase.from("player_game_stats").select(`*, games!inner(${GAME_COLS}, team_id)`)
      .eq("games.team_id", teamId).eq("games.season", season),
    supabase.from("events").select(`*, games!inner(${GAME_COLS}, team_id)`)
      .eq("games.team_id", teamId).eq("games.season", season)
      .eq("type", "made_fg").not("confirmed_at", "is", null),
    // Located attempts (Tiger Tally app spots). Empty until the shots migration is run.
    allRows<SeasonShot>((from, to) => supabase.from("shots").select(`*, games!inner(${GAME_COLS}, team_id)`)
      .eq("games.team_id", teamId).eq("games.season", season).order("id").range(from, to)),
  ]);
  const all = (lines ?? []) as SeasonLine[];
  all.sort((a, b) => b.games.game_date.localeCompare(a.games.game_date));
  return {
    seasons: [...new Set((seasons ?? []).map((s) => s.season as string))].sort().reverse(),
    lines: all,
    events: (events ?? []) as SeasonEvent[],
    located,
  };
}

/** Supabase returns at most 1,000 rows a request: read page by page. A missing table reads as empty. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error || !data?.length) break;
    out.push(...(data as T[]));
    if (data.length < 1000) break;
  }
  return out;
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

/**
 * Games for the season charts: every game with a box score or located shots, newest first.
 * Located shots win for a side when present (each attempt has a spot); otherwise the box score's zones.
 */
export function seasonGames(lines: SeasonLine[], located: SeasonShot[]) {
  const map = new Map<string, { game: GameRef; lines: SeasonLine[]; shots: SeasonShot[] }>();
  for (const l of lines) {
    const g = map.get(l.game_id) ?? { game: l.games, lines: [], shots: [] };
    g.lines.push(l); map.set(l.game_id, g);
  }
  for (const s of located) {
    const g = map.get(s.game_id) ?? { game: s.games, lines: [], shots: [] };
    g.shots.push(s); map.set(s.game_id, g);
  }
  return [...map.values()].sort((a, b) => b.game.game_date.localeCompare(a.game.game_date));
}
