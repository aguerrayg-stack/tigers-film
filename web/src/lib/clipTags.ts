import type { SupabaseClient } from "@supabase/supabase-js";
import { labelOn, tagInfo, tagsByEvent, type Tagged, type TagRow } from "./playTags";
import type { TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

/** Tag names as they read on the film: "Transition 3", "Drove left". */
export const tagLabels = (e: ClipEvent, tags: Tagged[]) => tags.map((t) => labelOn(e, tagInfo(t.tag)));

/**
 * Tag names for clips from several games, by event id. Reads every basket of those games, because
 * the Tally's own tags are found by following the running score.
 */
export async function loadClipTags(supabase: SupabaseClient, gameIds: string[]): Promise<Record<string, string[]>> {
  const ids = [...new Set(gameIds)];
  if (!ids.length) return {};
  // Supabase returns at most 1,000 rows a request: read page by page. A table that isn't there yet reads as empty.
  async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await page(from, from + 999);
      if (error || !data?.length) return out;
      out.push(...(data as T[]));
      if (data.length < 1000) return out;
    }
  }
  const [events, plays, rows] = await Promise.all([
    all<ClipEvent>((a, b) => supabase.from("events").select("*").in("game_id", ids).in("type", ["made_fg", "ft_made"]).order("t_start_s").order("id").range(a, b)),
    all<TallyEventRow & { game_id: string }>((a, b) => supabase.from("tally_events")
      .select("game_id, source_id, seq, tapped_at, side, jersey, player_name, type, period, x, y, clock_s, extra").in("game_id", ids).order("game_id").order("seq").order("source_id").range(a, b)),
    all<TagRow>((a, b) => supabase.from("event_tags").select("event_id, tag, value, source, events!inner(game_id)").in("events.game_id", ids).order("event_id").order("tag").range(a, b)),
  ]);
  const out: Record<string, string[]> = {};
  for (const id of ids) {
    const mine = events.filter((e) => e.game_id === id);
    const has = new Set(mine.map((e) => e.id));
    const tags = tagsByEvent(mine, plays.filter((p) => p.game_id === id), rows.filter((r) => has.has(r.event_id)));
    for (const e of mine) { const t = tagLabels(e, tags.get(e.id) ?? []); if (t.length) out[e.id] = t; }
  }
  return out;
}
