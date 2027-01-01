"use client";

import { useEffect, useRef, useState } from "react";
import { SHORT, W, ZONE, ZONE_SHAPES, sx, sy, zoneIdOf, type ZoneId } from "@/lib/zones";
import type { ClipEvent } from "@/lib/types";
import type { FineZone } from "@/lib/shots";

/** What to save on a clip for a zone, or to clear it. */
export function zoneChange(id: ZoneId | null) {
  const z = id && ZONE[id];
  return {
    cols: { shot_x: z ? z.spot[0] : null, shot_y: z ? z.spot[1] : null, zone: z ? z.fine : null },
    // A cleared zone stays cleared: the film doesn't fill it in again.
    extra: { shot_zone: id ?? undefined, shot_spot_by: id ? "zone" as const : "none" as const },
  };
}

/** The zone a clip's shot is in: the one the coach picked, or the one around its spot. */
export function zoneOfClip(e: ClipEvent): ZoneId | null {
  const z = e.extra?.shot_zone;
  if (z && z in ZONE) return z as ZoneId;
  return e.shot_x != null && e.shot_y != null ? zoneIdOf({ x: e.shot_x, y: e.shot_y, zone: (e.zone ?? null) as FineZone | null }) : null;
}

/** Nobody has looked at this zone yet: it is the film's best read. */
export const zoneFromFilm = (e: ClipEvent) => e.extra?.shot_spot_by === "film" && zoneOfClip(e) != null;

/** Room the open court needs, in pixels. */
const TALL = 400;

/** Where the shot was taken: one tap on a small court that opens over the film, so the tags keep their room. W opens it. */
export default function ZonePicker({ value, fromFilm = false, points, suggested, onPick }: {
  value: ZoneId | null; /** The Mac read it from the film. */ fromFilm?: boolean; /** 2 or 3 when the shot's worth is known: only those zones can be picked. */ points?: number; /** Zone the Tiger Tally has. */ suggested?: ZoneId | null;
  onPick: (z: ZoneId | null) => void;
}) {
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ right: number; bottom: number } | null>(null);
  const [over, setOver] = useState<ZoneId | null>(null);

  function toggle() {
    const r = btn.current?.getBoundingClientRect();
    // Beside the button on a computer, and always whole on the screen; along the bottom on a phone.
    setAt(at || !r ? null : window.innerWidth < 1024 ? { right: 8, bottom: 8 }
      : { right: window.innerWidth - r.left + 20, bottom: Math.max(12, Math.min(window.innerHeight - r.bottom - 60, window.innerHeight - TALL - 12)) });
    setOver(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.key.toLowerCase() === "w") toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !btn.current?.contains(t)) setAt(null); };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [at]);

  // Tapping the film's own zone says it is right.
  const pick = (z: ZoneId) => { onPick(z === value && !fromFilm ? null : z); setAt(null); };
  return (
    <>
      <button ref={btn} type="button" aria-expanded={!!at} aria-haspopup="dialog" onClick={toggle}
        className={`flex min-h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-left text-sm lg:min-h-8 ${value ? "border-accent/60 bg-accent/10" : "border-line text-white/75 hover:border-accent/60 hover:text-white"}`}>
        <span className="text-white/55">{fromFilm ? "Film zone" : "Zone"}</span>
        <span className="min-w-0 flex-1 truncate">{value ? ZONE[value].name : suggested ? <span className="text-accent-2">{ZONE[suggested].name}?</span> : "Tap to pick"}</span>
        <kbd className="hidden font-mono text-[10px] text-white/40 sm:inline">W</kbd>
      </button>
      {at && (
        <div ref={box} role="dialog" aria-label="Where was the shot?" style={at}
          className="fixed z-[60] w-[min(26rem,calc(100vw-1rem))] rounded-xl border border-line bg-panel p-3 shadow-2xl">
          <div className="mb-2 flex items-center gap-2 text-sm">
            <p className="min-w-0 flex-1 truncate font-semibold">{over ? ZONE[over].name : "Where was the shot?"}</p>
            {value && <button type="button" className="text-white/60 hover:text-white" onClick={() => { onPick(null); setAt(null); }}>Clear</button>}
            <button type="button" className="text-white/60 hover:text-white" onClick={() => setAt(null)}>Close</button>
          </div>
          <svg viewBox={`0 0 ${W} ${SHORT}`} className="w-full rounded-lg" onMouseLeave={() => setOver(null)}>
            {ZONE_SHAPES.map((z) => {
              const off = !!points && z.points !== points, on = z.id === value, hint = !value && z.id === suggested;
              return (
                <path key={z.id} d={z.d(SHORT)} role="button" aria-label={z.name} aria-pressed={on} aria-disabled={off || undefined} tabIndex={off ? -1 : 0}
                  onMouseEnter={() => setOver(off ? null : z.id)} onClick={() => { if (!off) pick(z.id); }}
                  onKeyDown={(e) => { if (!off && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); pick(z.id); } }}
                  fill={on ? "#ff6b1f" : off ? "#0f0f12" : over === z.id ? "#7a4417" : hint ? "#4d2f17" : "#2a2a31"}
                  stroke="var(--background)" strokeWidth={0.35} className={off ? "" : "cursor-pointer outline-none focus-visible:brightness-150"} />
              );
            })}
            <g pointerEvents="none" fill="none" stroke="rgba(255,255,255,0.75)">
              <line x1={sx(-3)} x2={sx(3)} y1={sy(-1.25)} y2={sy(-1.25)} strokeWidth={0.25} />
              <circle cx={sx(0)} cy={sy(0)} r={0.75} stroke="var(--accent)" strokeWidth={0.25} />
            </g>
          </svg>
          <p className="mt-2 text-xs text-white/55">{fromFilm && "Your Mac read this from the film. Tap the right zone if it is off. "}Basket at the top. Left and right are as you face it.</p>
        </div>
      )}
    </>
  );
}
