"use client";

import { useEffect } from "react";
import { PLAY_TAGS, TAG_INFO, type PlayTag, type Tagged } from "@/lib/playTags";
import type { ClipEvent } from "@/lib/types";

/** Play-type buttons for the clip that's showing. Each has a keyboard letter so a coach can tag while watching. */
export default function TagBar({ event, tags, isCoach, onToggle, onNext }: {
  event: ClipEvent; tags: Tagged[]; isCoach: boolean; onToggle: (tag: PlayTag) => void; onNext?: () => void;
}) {
  const by = new Map(tags.map((t) => [t.tag, t.by]));
  const offered = PLAY_TAGS.filter((t) => by.has(t.tag) || !t.points || t.points.includes(event.points ?? 0));

  useEffect(() => {
    if (!isCoach) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (k === "n" && onNext) return onNext();
      const hit = offered.find((t) => t.key === k);
      if (hit) onToggle(hit.tag);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!isCoach) return tags.length ? <TagChips tags={tags} /> : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Play type">
        {offered.map((t) => {
          const who = by.get(t.tag);
          return (
            <button key={t.tag} type="button" aria-pressed={!!who} onClick={() => onToggle(t.tag)}
              title={who === "tally" ? "From the Tiger Tally. Tap to take it off." : undefined}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm transition ${
                who === "coach" ? "border-accent bg-accent font-semibold text-black"
                  : who === "tally" ? "border-accent bg-accent/15 text-accent-2"
                  : "border-line bg-white/[0.02] text-white/75 hover:border-accent/60 hover:text-white"}`}>
              {t.label}
              <kbd className={`hidden font-mono text-[10px] uppercase sm:inline ${who === "coach" ? "text-black/60" : "text-white/40"}`}>{t.key}</kbd>
            </button>
          );
        })}
        {onNext && <button type="button" className="ml-auto text-sm text-white/70 hover:text-white" onClick={onNext}>Next <kbd className="hidden font-mono text-[10px] text-white/40 sm:inline">N</kbd></button>}
      </div>
      {tags.some((t) => t.by === "tally") && <p className="text-xs text-white/50">Outlined play types came from the Tiger Tally. Tap one to take it off.</p>}
    </div>
  );
}

export function TagChips({ tags }: { tags: Tagged[] }) {
  return <span className="inline-flex flex-wrap gap-1">{tags.map((t) => <span key={t.tag} className="chip">{TAG_INFO[t.tag].short}</span>)}</span>;
}
