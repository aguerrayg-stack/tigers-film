"use client";

import { useEffect, useState } from "react";
import { buttonFor, CUSTOM_MAX, labelOn, PLAY_TAGS, TAG_ROWS, tagInfo, tagNamed, type PlayTag, type Tagged } from "@/lib/playTags";
import type { ClipEvent } from "@/lib/types";

const YOURS_SHOWN = 6;
/** Number keys for the coach's own most-used tags. 1 and 2 are the finishes. */
const YOURS_KEYS = "34567890";

const FOLD = "min-h-9 rounded-lg px-2.5 text-sm text-white/60 hover:bg-white/5 hover:text-white group-data-[side]:lg:min-h-7 group-data-[side]:lg:px-2 group-data-[side]:lg:text-[13px]";

/** Play-type buttons for the clip that's showing. Each has a keyboard letter so a coach can tag while watching. */
export default function TagBar({ event, tags, custom, isCoach, onToggle, onNext }: {
  event: ClipEvent; tags: Tagged[]; /** Tags this staff made up. */ custom: PlayTag[]; isCoach: boolean; onToggle: (tag: PlayTag) => void; onNext?: () => void;
}) {
  const by = new Map<PlayTag, Tagged["by"]>();
  for (const t of tags) if (by.get(buttonFor(t.tag)) !== "coach") by.set(buttonFor(t.tag), t.by);
  const [name, setName] = useState<string | null>(null);
  /** Whether the coach folded the made-up tags. Until they choose, the page folds them and the big view shows all. */
  const [fold, setFold] = useState<boolean | null>(null);
  const keyed = custom.map(tagInfo).filter((t) => !t.old).map((t, i) => ({ ...t, key: YOURS_KEYS[i] ?? "" }));
  const offered = [...PLAY_TAGS, ...keyed, ...custom.map(tagInfo).filter((t) => t.old)].filter((t) => by.has(t.tag) || !t.old);

  useEffect(() => {
    if (!isCoach) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (k === "n" && onNext) return onNext();
      const hit = offered.find((t) => t.key && t.key === k);
      if (hit) onToggle(hit.tag);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function addTag() {
    const tag = tagNamed(name ?? "", custom);
    if (tag && !by.has(tag)) onToggle(tag);
    setName(null);
  }

  // In the page a long list of made-up tags folds, but one that is on this clip always shows. The big view starts with all.
  const inRow = (row: string) => {
    const all = offered.filter((t) => t.row === row);
    const folded = row !== "Yours" || fold === false || all.length <= YOURS_SHOWN + 1 ? []
      : all.filter((t, i) => i >= YOURS_SHOWN && !by.has(t.tag));
    return { all, folded };
  };

  if (!isCoach) return tags.length ? <TagChips tags={tags} /> : null;
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 group-data-[side]:lg:gap-y-1.5">
      <p className="hidden w-full text-xs text-white/55 group-data-[big]:max-lg:block">Tap every tag that fits. A clip can have several.</p>
      {TAG_ROWS.map((row) => (
        <div key={row} role="group"
          className={`flex flex-wrap items-center gap-1.5 ${row === "Defense" || row === "Yours" ? "w-full group-data-[side]:lg:w-auto" : "w-full"}`} aria-label={`${row} tags`}>
          <span className="w-full text-xs text-white/50 sm:w-14 group-data-[big]:w-full group-data-[side]:w-full">{row}</span>
          {inRow(row).all.map((t) => {
            const who = by.get(t.tag);
            return (
              <button key={t.tag} type="button" aria-pressed={!!who} onClick={() => onToggle(t.tag)}
                title={who === "tally" ? "From the Tiger Tally. Tap to take it off." : t.hint}
                className={`${inRow(row).folded.includes(t) ? fold ? "hidden" : "hidden group-data-[big]:inline-flex" : "inline-flex"} min-h-9 items-center gap-1.5 group-data-[big]:lg:min-h-8 group-data-[big]:lg:px-2 group-data-[side]:lg:min-h-7 group-data-[side]:lg:px-2 group-data-[side]:lg:text-[13px] rounded-lg border px-2.5 text-sm transition ${
                  who === "coach" ? "border-accent bg-accent font-semibold text-black"
                    : who === "tally" ? "border-accent bg-accent/15 text-accent-2"
                    : "border-line bg-white/[0.02] text-white/75 hover:border-accent/60 hover:text-white"}`}>
                {labelOn(event, t)}
                {t.key && <kbd className={`hidden font-mono text-[10px] uppercase sm:inline ${who === "coach" ? "text-black/60" : "text-white/40"}`}>{t.key}</kbd>}
              </button>
            );
          })}
          {row === "Yours" && inRow(row).all.length > YOURS_SHOWN + 1 && (<>
            {inRow(row).folded.length > 0 && <button type="button" className={`${FOLD} ${fold ? "" : "group-data-[big]:hidden"}`} onClick={() => setFold(false)}>{inRow(row).folded.length} more</button>}
            {!fold && <button type="button" className={`${FOLD} ${fold === null ? "hidden group-data-[big]:inline-block" : ""}`} onClick={() => setFold(true)}>Show less</button>}
          </>)}
          {row === "Yours" && (name == null ? (
            <button type="button" className="min-h-9 rounded-lg border border-dashed border-line px-2.5 text-sm group-data-[side]:lg:min-h-7 group-data-[side]:lg:px-2 group-data-[side]:lg:text-[13px] text-white/75 hover:border-accent/60 hover:text-white" onClick={() => setName("")}>+ New tag</button>
          ) : (
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); addTag(); }}>
              <input className="input min-h-9 w-40 py-1 text-sm" aria-label="New tag name" placeholder="Name your tag" maxLength={CUSTOM_MAX} autoFocus
                value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setName(null); }} />
              <button className="btn-ghost" disabled={!name.trim()}>Add</button>
            </form>
          ))}
        </div>
      ))}
      {tags.some((t) => t.by === "tally") && <p className="w-full text-xs text-white/50">Outlined play types came from the Tiger Tally. Tap one to take it off.</p>}
    </div>
  );
}

export function TagChips({ tags }: { tags: Tagged[] }) {
  return <span className="inline-flex flex-wrap gap-1">{tags.map((t) => <span key={t.tag} className="chip">{tagInfo(t.tag).short}</span>)}</span>;
}
