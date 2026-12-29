import type { SupabaseClient } from "@supabase/supabase-js";
import type { Basket } from "./baskets";

/** A clip to take a game's picture from, and a link to it. */
export type Still = { event: Basket; url: string };

/** One picture for each game, by game id: a made shot from the middle of the film, away from warmups and streams still starting up. */
export async function gameStills(supabase: SupabaseClient, baskets: Basket[], gameIds: string[]): Promise<Map<string, Still>> {
  const picks = [...new Set(gameIds)].flatMap((id) => {
    const shots = baskets.filter((e) => e.game_id === id && e.type === "made_fg" && e.clip_status === "ready" && e.clip_path).sort((a, b) => a.t_start_s - b.t_start_s);
    // Ours on our film, the scouted team's on theirs.
    const best = shots.filter((e) => (e.side === "opp") === (e.games.kind === "scouting"));
    const list = best.length ? best : shots;
    return list.length ? [list[Math.floor(list.length / 2)]] : [];
  });
  if (!picks.length) return new Map();
  const { data } = await supabase.storage.from("clips").createSignedUrls(picks.map((e) => e.clip_path!), 4 * 60 * 60);
  const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return new Map(picks.flatMap((e) => { const url = urls.get(e.clip_path!); return url ? [[e.game_id, { event: e, url }] as const] : []; }));
}
