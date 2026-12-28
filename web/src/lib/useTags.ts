"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { buttonFor, customTags, EXCLUSIVE, tagRank, tagsByEvent, type PlayTag, type TagRow } from "./playTags";
import type { TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

/** A game's play-type tags, and a toggle that saves the coach's tap. */
export function useTags(events: ClipEvent[], plays: TallyEventRow[], initial: TagRow[], teamTags: string[] = []) {
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const tags = useMemo(() => tagsByEvent(events, plays, rows), [events, plays, rows]);
  // Most-used first, ranked once when the page opens so buttons don't move while the coach is tapping.
  const [rank] = useState(() => tagRank(teamTags));
  const custom = useMemo(() => customTags([...teamTags, ...rows.map((r) => r.tag)], rank), [teamTags, rows, rank]);

  async function toggle(eventId: string, tag: PlayTag) {
    const has = (t: PlayTag) => !!tags.get(eventId)?.some((x) => x.tag === t);
    // Older tags merged into this button go off with it.
    const under = (tags.get(eventId) ?? []).map((x) => x.tag).filter((t) => buttonFor(t) === tag);
    const on = !under.length;
    const other = EXCLUSIVE[tag];
    const next: TagRow[] = (on ? [tag] : under).map((t) => ({ event_id: eventId, tag: t, value: on ? "yes" : "no", source: "coach" }));
    if (on && other && has(other)) next.push({ event_id: eventId, tag: other, value: "no", source: "coach" });
    const replaced = (r: TagRow) => r.event_id === eventId && next.some((n) => n.tag === r.tag);
    const before = rows.filter(replaced);
    setRows((cur) => [...cur.filter((r) => !replaced(r)), ...next]);
    setError(null);

    const supabase = createClient();
    const { error: e1 } = await supabase.from("event_tags").delete().eq("event_id", eventId).in("tag", next.map((n) => n.tag));
    const { error: e2 } = e1 ? { error: e1 } : await supabase.from("event_tags").insert(next);
    if (e2) {
      setRows((cur) => [...cur.filter((r) => !replaced(r)), ...before]);
      setError(`Couldn't save that play type: ${e2.message}`);
    }
  }

  return { tags, custom, toggle, error };
}
