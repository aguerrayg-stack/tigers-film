"use client";

import { useEffect, useRef, useState } from "react";
import { playRange } from "@/lib/trim";
import type { ClipEvent } from "@/lib/types";

/** A still from a clip, just before the shot goes up. Loads once it's scrolled near, so a long list stays quick. */
export default function Thumb({ event, url, className = "" }: { event: ClipEvent; url?: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); seen.disconnect(); } }, { rootMargin: "150px" });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  const { from, to } = playRange(event);
  const at = Math.max(from + 0.1, Math.min((event.t_event_s ?? event.t_start_s) - event.t_start_s - 1.5, (to ?? Infinity) - 0.2));
  return (
    <span ref={box} aria-hidden="true" className={`relative block aspect-video shrink-0 overflow-hidden rounded-md bg-white/5 ${className}`}>
      {near && url && <video src={`${url}#t=${at.toFixed(1)}`} muted playsInline preload="metadata" tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />}
    </span>
  );
}
