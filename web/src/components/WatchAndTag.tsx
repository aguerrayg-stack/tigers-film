"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The clip with its tags and scorer. Normally stacked in the page; in the big view the film fills
 * the screen with everything to tap beside it, so a coach never has to leave the film to tag.
 */
export default function WatchAndTag({ film, children, position, onPrev, onNext, side = false, below }: {
  film: React.ReactNode; children: React.ReactNode; position: string; onPrev?: () => void; onNext?: () => void;
  /** Film and tags beside each other in the page too, with the step buttons under the tags. */ side?: boolean;
  /** Goes under the film when side is on. */ below?: React.ReactNode;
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

  if (side) {
    return (
      <div ref={box} data-big={big || undefined} data-side
        className={big ? "group fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background p-3 lg:grid lg:grid-cols-[minmax(0,1fr)_24.5rem] lg:gap-4 lg:overflow-hidden lg:p-4"
          : "group flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_24.5rem] lg:gap-4"}>
        <div className={`min-w-0 space-y-3 ${big ? "lg:self-center" : ""}`}>{film}{below}</div>
        <div className={`mt-3 flex min-h-0 flex-col lg:mt-0 ${big ? "lg:max-h-[calc(100dvh-2rem)]" : "lg:max-h-[calc(100dvh-8.25rem)]"}`}>
          <div className="min-h-0 space-y-3 lg:overflow-y-auto">{children}</div>
          <div className="sticky bottom-14 z-10 group-data-[big]:bottom-0 -mx-1 flex items-center gap-2 bg-background px-1 py-2.5 lg:static lg:pb-0">
            <button type="button" className="btn-ghost" disabled={!onPrev} onClick={onPrev}>‹ Back</button>
            <button type="button" className="btn-ghost" onClick={big ? close : open}
              title="Space plays or pauses. Esc closes full screen.">{big ? "Close full screen" : "Tag full screen"}</button>
            <button type="button" className="btn ml-auto px-6" disabled={!onNext} onClick={onNext}>Next › <kbd className="hidden font-mono text-[10px] text-black/60 sm:inline">N</kbd></button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={box} data-big={big || undefined}
      className={big ? "group fixed inset-0 z-50 flex flex-col bg-background lg:flex-row" : "group space-y-3"}>
      <div className={big ? "flex shrink-0 flex-col justify-center gap-3 p-3 lg:min-w-0 lg:flex-1 lg:p-4" : "space-y-3"}>
        {film}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" disabled={!onPrev} onClick={onPrev}>‹ Previous</button>
          <button type="button" className="btn-ghost" disabled={!onNext} onClick={onNext}>Next › <kbd className="hidden font-mono text-[10px] text-white/40 sm:inline">N</kbd></button>
          <span className="muted">{position}</span>
          {big && <span className="hidden text-xs text-white/50 lg:inline">Space plays or pauses. Esc closes.</span>}
          <button type="button" className={`${big ? "btn-ghost" : "btn"} ml-auto`} onClick={big ? close : open}>{big ? "Close big view" : "Watch & tag full screen"}</button>
        </div>
      </div>
      <div className={big ? "min-h-0 flex-1 space-y-4 overflow-y-auto border-t border-line p-4 lg:w-[380px] lg:flex-none lg:border-t-0 lg:border-l" : "space-y-3"}>
        {children}
      </div>
    </div>
  );
}
