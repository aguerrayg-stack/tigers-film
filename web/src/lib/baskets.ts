import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClipEvent } from "./types";

export type BasketGame = { opponent: string; game_date: string; season: string; kind: string; location: string | null; film_source: string | null; film_url: string | null };
export type Basket = ClipEvent & { games: BasketGame };
export type PlayerBaskets = { jersey: string; name: string; baskets: Basket[]; games: number };

/** Every made basket and free throw found on a team's film, oldest film time first. "Not a basket" clips are left out. */
export async function loadBaskets(supabase: SupabaseClient, teamId: string, jersey?: string): Promise<Basket[]> {
  const out: Basket[] = [];
  // Supabase returns at most 1,000 rows a request: read page by page.
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("events")
      .select("*, games!inner(opponent, game_date, season, kind, location, film_source, film_url, team_id)")
      .eq("games.team_id", teamId).in("type", ["made_fg", "ft_made"]);
    if (jersey) q = q.eq("side", "us").eq("jersey_read", jersey).not("confirmed_at", "is", null);
    const { data, error } = await q.order("t_start_s").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Basket[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  return out.filter((e) => !e.extra?.rejected);
}

/** Is this one of our players' confirmed baskets? Scouting film is other teams' players, so it never counts. */
export const isOurs = (e: Basket) => e.side === "us" && !!e.confirmed_at && !!e.jersey_read && e.games.kind !== "scouting";

/** Newest game first, then film order. */
export const byGameThenTime = (a: Basket, b: Basket) =>
  b.games.game_date.localeCompare(a.games.game_date) || a.game_id.localeCompare(b.game_id) || a.t_start_s - b.t_start_s;

/**
 * Our players with baskets on film, most baskets first. Grouped by jersey number, because the
 * same player can be "Pep" in one Tally and "Jayden Pimentel" in the next.
 */
export function playersOf(baskets: Basket[], roster: Map<string, string>): PlayerBaskets[] {
  const map = new Map<string, Basket[]>();
  for (const e of baskets.filter(isOurs)) map.set(e.jersey_read!, [...(map.get(e.jersey_read!) ?? []), e]);
  return [...map].map(([jersey, list]) => {
    list.sort(byGameThenTime);
    return { jersey, name: roster.get(jersey) ?? nameOn(list), baskets: list, games: new Set(list.map((e) => e.game_id)).size };
  }).sort((a, b) => b.baskets.length - a.baskets.length || Number(a.jersey) - Number(b.jersey));
}

/** The name used in the newest game that has one: "#2 Pep" is "Pep". */
function nameOn(list: Basket[]) {
  for (const e of list) {
    const name = (e.extra?.scorer_label ?? "").replace(/^#\d+\s*/, "").trim();
    if (name) return name;
  }
  return "";
}

/** Our roster names by jersey number for a season. */
export async function rosterNames(supabase: SupabaseClient, teamId: string, season: string) {
  const { data } = await supabase.from("players").select("jersey_number, name").eq("team_id", teamId).eq("season", season).eq("is_opponent", false);
  return new Map((data ?? []).map((p) => [p.jersey_number as string, p.name as string]));
}
