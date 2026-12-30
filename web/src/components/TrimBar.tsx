"use client";

import { useEffect, useState, type RefObject } from "react";
import { createClient } from "@/lib/supabase/client";
import { playRange, withoutTrim, type Trim } from "@/lib/trim";
import type { ClipEvent } from "@/lib/types";

const SHORTEST_S = 1;
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
// Two sliders on one track: only the handles take the pointer, so both can be reached.
const HANDLE = "pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent focus-visible:outline-none "
  + "[&::-webkit-slider-runnable-track]:h-full [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-10 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:cursor-ew-resize [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-md [&::-webkit-slider-thumb]:bg-accent focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-white "
  + "[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-10 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:cursor-ew-resize [&::-moz-range-thumb]:rounded-md [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-accent";

/** Set where a clip starts and stops. The clip file isn't touched, so it works with the Mac off and can be undone any time. */
export default function TrimBar({ event, trim, video, onSeek, onDone }: {
  event: ClipEvent; trim: Trim | null; video: RefObject<HTMLVideoElement | null>; /** Go to a second of the clip, and play from there or stop on it. */ onSeek: (s: number, play?: boolean) => void; /** Saved with this trim, or closed with nothing changed. */ onDone: (saved?: Trim | null) => void;
}) {
  const [len, setLen] = useState(() => video.current?.duration || event.t_end_s - event.t_start_s);
  const [draft, setDraft] = useState(() => { const r = playRange(event, trim); return { from: r.from, to: r.to ?? Infinity }; });
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const from = draft.from, to = Math.min(draft.to, len);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const tick = () => { setNow(v.currentTime); if (v.duration) setLen(v.duration); };
    tick();
    v.addEventListener("timeupdate", tick);
    v.addEventListener("loadedmetadata", tick);
    return () => { v.removeEventListener("timeupdate", tick); v.removeEventListener("loadedmetadata", tick); };
  }, [video]);

  const setFrom = (s: number) => { const x = Math.max(0, Math.min(s, to - SHORTEST_S)); setDraft({ from: x, to: draft.to }); return x; };
  const setTo = (s: number) => { const x = Math.min(len, Math.max(s, from + SHORTEST_S)); setDraft({ from, to: x >= len - 0.05 ? Infinity : x }); return x; };
  // While trimming, the clip plays only the part being kept.
  useEffect(() => {
    const v = video.current;
    if (v && !v.paused && !v.seeking && now >= to) v.pause();
  }, [now, to, video]);

  async function save() {
    setBusy(true); setErr(null);
    const keep: Trim = { ...(from > 0.05 ? { from: event.t_start_s + from } : {}), ...(draft.to < len ? { to: event.t_start_s + draft.to } : {}) };
    const next = Object.keys(keep).length ? keep : null;
    const events = createClient().from("events");
    // Read it fresh, so a scorer or assist saved a moment ago isn't lost.
    const { data, error } = await events.select("extra").eq("id", event.id).single();
    const { error: e2 } = error ? { error } : await createClient().from("events")
      .update({ extra: { ...withoutTrim(data.extra), ...(next ? { trim: next } : {}) } }).eq("id", event.id);
    setBusy(false);
    if (e2) return setErr(`Could not save the trim: ${e2.message}`);
    onDone(next);
  }

  const pct = (s: number) => `${(Math.min(s, len) / len) * 100}%`;
  return (
    // Letters typed here don't reach the tag buttons.
    <div role="group" aria-label="Trim this clip" className="mt-2 space-y-2.5 rounded-xl bg-panel p-3" onKeyDown={(e) => e.stopPropagation()}>
      <div className="relative h-10 rounded-md bg-white/10">
        <div className="absolute inset-y-0 border-y-2 border-accent bg-accent/20" style={{ left: pct(from), right: `calc(100% - ${pct(to)})` }} />
        <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: pct(now) }} />
        <input type="range" aria-label="Clip starts" aria-valuetext={fmt(from)} className={HANDLE} min={0} max={len} step={0.1} value={from} onChange={(e) => onSeek(setFrom(Number(e.target.value)))} />
        <input type="range" aria-label="Clip ends" aria-valuetext={fmt(to)} className={HANDLE} min={0} max={len} step={0.1} value={to} onChange={(e) => onSeek(setTo(Number(e.target.value)))} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost py-1.5" onClick={() => setFrom(now)}>Start here</button>
        <button type="button" className="btn-ghost py-1.5" onClick={() => setTo(now)}>End here</button>
        <button type="button" className="btn-ghost py-1.5" onClick={() => onSeek(from, true)}>Preview</button>
        <span className="text-sm text-white/70 tabular-nums">{fmt(from)} to {fmt(to)}, {(to - from).toFixed(1)} s</span>
        <span className="ml-auto flex flex-wrap gap-2">
          {(from > 0 || draft.to < len) && <button type="button" className="btn-ghost py-1.5" onClick={() => setDraft({ from: 0, to: Infinity })}>Full clip</button>}
          <button type="button" className="btn-ghost py-1.5" onClick={() => onDone()}>Cancel</button>
          <button type="button" className="btn py-1.5" disabled={busy} onClick={save}>Save trim</button>
        </span>
      </div>
      {err && <p role="alert" className="text-sm text-amber-200">{err}</p>}
    </div>
  );
}
