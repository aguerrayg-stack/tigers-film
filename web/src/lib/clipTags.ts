import type { SupabaseClient } from "@supabase/supabase-js";
import { labelOn, tagInfo, tagsByEvent, type Tagged, type TagRow } from "./playTags";
import type { TallyEventRow } from "./tallyMatch";
import { DEFENSE, FOULED, groupOf } from "./tagGroups";
import type { ClipEvent } from "./types";

/** Tag names as they read on the film: "Transition 3", "Drove left". */
export const tagLabels = (e: ClipEvent, tags: Tagged[]) => tags.map((t) => labelOn(e, tagInfo(t.tag)));

/** Counts tag names over some clips, most used first. */
export function countTags(ids: string[], tags: Record<string, string[]>): [string, number][] {
  const n = new Map<string, number>();
  for (const id of ids) for (const t of tags[id] ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** "Drove right ×3, Cut ×2": how a player scores, leaving out free throws and the defense they saw. */
export const habits = (ids: string[], tags: Record<string, string[]>) =>
  countTags(ids, tags).filter(([t]) => groupOf(t) !== DEFENSE && groupOf(t) !== FOULED).slice(0, 2).map(([t, n]) => `${t} ×${n}`).join(", ");

/** Tag names for clips from several games, by event id. */
export async function loadClipTags(supabase: SupabaseClient, gameIds: string[]) {
  return (await loadTags(supabase, gameIds)).labels;
}

/**
 * Tag names by event id, and which tags come from the Tally. Reads every basket of those games, because
 * the Tally's own tags are found by following the running score.
 */
export async function loadTags(supabase: SupabaseClient, gameIds: string[]): Promise<{ labels: Record<string, string[]>; tally: TagRow[] }> {
  const ids = [...new Set(gameIds)];
  if (!ids.length) return { labels: {}, tally: [] };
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
  const labels: Record<string, string[]> = {}, tally: TagRow[] = [];
  for (const id of ids) {
    const mine = events.filter((e) => e.game_id === id);
    const has = new Set(mine.map((e) => e.id));
    const tags = tagsByEvent(mine, plays.filter((p) => p.game_id === id), rows.filter((r) => has.has(r.event_id)));
    for (const e of mine) {
      const on = tags.get(e.id) ?? [], t = tagLabels(e, on);
      if (t.length) labels[e.id] = t;
      for (const x of on) if (x.by === "tally") tally.push({ event_id: e.id, tag: x.tag, value: "yes", source: "tally" });
    }
  }
  return { labels, tally };
}
