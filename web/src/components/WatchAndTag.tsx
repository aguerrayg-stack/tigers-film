"use client";

import { useEffect, useRef, useState } from "react";

/** The scorer's box stays at the top of the big view's column while the tags scroll under it. */
export const PINNED = "group-data-[big]:border-b group-data-[big]:border-line group-data-[big]:bg-background group-data-[big]:pb-3 group-data-[big]:lg:sticky group-data-[big]:lg:-top-3 group-data-[big]:lg:z-10 group-data-[big]:lg:-mt-3 group-data-[big]:lg:pt-3";

/**
 * The clip with its tags and scorer. In the page the choices of clips are there too; in the big view the
 * film fills the screen with just the tags and the scorer beside it, so a coach never has to leave the film to tag.
 */
export default function WatchAndTag({ film, children, position, onPrev, onNext, top, strip, below, tagging = true }: {
  film: React.ReactNode; children: React.ReactNode; position: string; onPrev?: () => void; onNext?: () => void;
  /** Choices of clips, above the tags. Only in the page: the big view is for the film and its tags. */ top?: React.ReactNode;
  /** Every clip in the list, to jump to any of them. Under the film in both views. */ strip?: React.ReactNode;
  /** Goes under that in the page. */ below?: React.ReactNode;
  /** Off where people only watch. */ tagging?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [big, setBig] = useState(false);

  function open() {
    setBig(true);
    // Safari on iPhone can't do this; there the view still covers the page.
    box.current?.requestFullscreen?.().catch(() => {});
  }
  function close() {
    setBig(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }

  useEffect(() => {
    if (!big) return;
    const onScreen = () => { if (!document.fullscreenElement) setBig(false); };
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null;
      if (at?.closest?.("input, textarea, select")) return;
      if (e.key === "Escape") return setBig(false);
      if (e.key !== " " || at?.tagName === "VIDEO") return;
      // Space plays and pauses, even right after a tap on a tag button.
      e.preventDefault();
      if (at?.tagName === "BUTTON") at.blur();
      const v = box.current?.querySelector("video");
      if (v?.paused) void v.play().catch(() => {}); else v?.pause();
    };
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("fullscreenchange", onScreen);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = scroll;
      document.removeEventListener("fullscreenchange", onScreen);
      window.removeEventListener("keydown", onKey);
    };
  }, [big]);

  // Same elements in both views, so the film keeps playing when the view changes.
  return (
    <div ref={box} data-big={big || undefined} data-side={!big || undefined}
      // A tapped button lets go of the keyboard, so Enter finishes the clip instead of pressing it again.
      onClick={(e) => { if (e.detail > 0) (e.target as HTMLElement).closest?.("button")?.blur(); }}
      className={big ? "group fixed inset-0 z-50 flex flex-col bg-background lg:flex-row"
        : `group flex flex-col ${tagging ? "lg:grid lg:grid-cols-[minmax(0,1fr)_24.5rem] lg:gap-4" : ""}`}>
      <div className={big ? "flex shrink-0 flex-col justify-center gap-2 p-2 lg:min-w-0 lg:flex-1 lg:gap-1.5" : "min-w-0 space-y-3"}>
        {film}
        {strip}
        {big ? (
          <div className="flex flex-wrap items-center gap-2 lg:[&>button]:py-1">
            <button type="button" className="btn-ghost" disabled={!onPrev} onClick={onPrev}>‹ Previous</button>
            <button type="button" className="btn-ghost" disabled={!onNext} onClick={onNext}>Next › {tagging && <kbd className="hidden font-mono text-[10px] text-white/40 sm:inline">N</kbd>}</button>
            <span className="muted">{position}</span>
            <span className="hidden text-xs text-white/50 lg:inline">Space plays or pauses. Esc closes.</span>
            <button type="button" className="btn-ghost ml-auto" onClick={close}>Close big view</button>
          </div>
        ) : below}
      </div>
      <div className={big ? "min-h-0 flex-1 overflow-y-auto border-t border-line p-4 lg:w-[264px] lg:px-2.5 lg:py-3 lg:flex-none lg:border-t-0 lg:border-l"
        : "mt-3 flex min-h-0 flex-col lg:mt-0 lg:max-h-[calc(100dvh-8.25rem)]"}>
        <div className={big ? "space-y-4" : "min-h-0 space-y-3 lg:overflow-y-auto"}>{!big && top}{children}</div>
        {!big && (
          <div className={`flex items-center gap-2 py-2.5 ${tagging ? "sticky bottom-14 z-10 -mx-1 bg-background px-1 lg:static lg:pb-0" : ""}`}>
            <button type="button" className="btn-ghost" disabled={!onPrev} onClick={onPrev}>‹ Back</button>
            <button type="button" className="btn-ghost" onClick={open}>{tagging ? "Tag full screen" : "Full screen"}</button>
            <button type="button" className="btn ml-auto px-6" disabled={!onNext} onClick={onNext}>Next › {tagging && <kbd className="hidden font-mono text-[10px] text-black/60 sm:inline">N</kbd>}</button>
          </div>
        )}
      </div>
    </div>
  );
}
