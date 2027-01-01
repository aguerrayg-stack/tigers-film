"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import type { ClipEvent } from "@/lib/types";
import { jump, playRange, type Trim } from "@/lib/trim";
import { useClipLinks } from "./ClipLinks";
import TrimBar from "./TrimBar";

export type FilmInfo = { film_source: string | null; film_url: string | null };

function youtubeId(url: string | null) {
  return url ? /(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(url)?.[1] ?? null : null;
}

/** Whether this film's own full screen is on. Safari on iPhone only says so on the video. */
const isFull = (v: HTMLVideoElement) => document.fullscreenElement === v || !!(v as { webkitDisplayingFullscreen?: boolean }).webkitDisplayingFullscreen;

/** Plays one clip. Uses the cut clip when it exists, otherwise the YouTube film between the clip's times. */
export default function ClipPlayer({ event, film, onEnded, autoPlay, bare = false, canTrim = false, onStep, src, place }: {
  event: ClipEvent | null; film: FilmInfo | null; onEnded?: () => void; autoPlay?: boolean;
  /** Film only, because the page shows who scored and when somewhere else. On a phone the big view does show them, under the film. */ bare?: boolean;
  /** Coach: a button to set where the clip starts and ends. */ canTrim?: boolean;
  /** In a list: go to the next clip (1) or the one before (-1). The film's full screen then stays on from clip to clip, and the page takes the film keys. */ onStep?: (by: 1 | -1) => void;
  /** The clip's link when the page already has it, null while the page is getting it. Left out, the player asks for its own. */ src?: string | null;
  /** In a list: where this clip is in it. The same clip can come up twice, and then starts over. */ place?: number;
}) {
  const links = useClipLinks();
  const [asked, setUrl] = useState<string | null>(null);
  const url = src !== undefined ? src : links ? links[event?.clip_path ?? ""] ?? null : asked;
  const [err, setErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const router = useRouter();
  /** The clip being trimmed, and the last trim saved here, so it plays right away. */
  const [trimming, setTrimming] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ on: ClipEvent; trim: Trim | null } | null>(null);
  const trim = saved && saved.on === event ? saved.trim : event?.extra?.trim ?? null;
  const range = event ? playRange(event, trim) : { from: 0, to: null };
  const cutting = !!event && trimming === event.id;

  useEffect(() => {
    let cancelled = false;
    if (src !== undefined || links || !event?.clip_path || event.clip_status !== "ready") return;
    createClient().storage.from("clips").createSignedUrl(event.clip_path, 60 * 60).then(({ data, error }) => {
      if (cancelled) return;
      setUrl(data?.signedUrl ?? null);
      setErr(error ? error.message : null);
    });
    return () => { cancelled = true; setUrl(null); setErr(null); };
  }, [src, links, event?.clip_path, event?.clip_status]);

  useEffect(() => { if (video.current) video.current.playbackRate = slow ? 0.5 : 1; }, [slow, url]);

  // In a list one video element plays every clip: a new one would drop out of full screen.
  const inList = !!onStep, now = `${event?.id} ${place ?? ""}`, shown = useRef(now);
  useEffect(() => {
    const v = video.current;
    if (shown.current === now) return;
    shown.current = now;
    if (!inList || !v) return;
    v.currentTime = range.from;
    if (autoPlay || isFull(v)) void v.play().catch(() => {});
  }, [inList, now, range.from, autoPlay]);

  /** Whether they last moved around with Tab rather than the mouse. Chrome's :focus-visible can't tell once a key is down. */
  const tabbed = useRef(false);
  useEffect(() => {
    if (!onStep) return;
    const onKey = (e: KeyboardEvent) => {
      const v = video.current, k = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === "tab") tabbed.current = true;
      if (!v || !isFull(v)) {
        const on = e.target instanceof HTMLElement ? e.target : null;
        if (on?.closest("select, textarea, [contenteditable], input:not([type=checkbox])")) return;
        // Space still presses a button someone tabbed to. One they clicked gives up the key, or it would be pressed again.
        const control = k === " " ? on?.closest<HTMLElement>("button, a, input, summary") : null;
        if (control && tabbed.current) return;
        control?.blur();
      }
      const act: Record<string, () => void> = {
        arrowright: () => onStep(1), arrowleft: () => onStep(-1),
        // A clip that isn't cut yet has no film to move.
        " ": () => { if (v?.paused) void v.play().catch(() => {}); else v?.pause(); },
        z: () => { if (v) jump(v, -5, range); }, v: () => { if (v) jump(v, 5, range); }, d: () => setSlow((s) => !s),
      };
      if (!act[k]) return;
      // First, so the film's own controls don't also pause or skip on the same key.
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat || (k !== " " && k !== "d")) act[k]();
    };
    const onPointer = () => { tabbed.current = false; };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.removeEventListener("pointerdown", onPointer, true); };
  });

  if (!event) return <div className="flex aspect-video items-center justify-center rounded-lg bg-black/50 muted">Pick a clip</div>;

  const yt = youtubeId(film?.film_source === "youtube" ? film.film_url : null);
  let body: React.ReactNode;
  if (event.clip_status === "ready" && url) {
    body = (
      <video ref={video} key={inList ? "list" : `${event.id} ${url}`} src={url} controls playsInline autoPlay={autoPlay} onEnded={cutting ? undefined : onEnded}
        onLoadedMetadata={(e) => { if (range.from) e.currentTarget.currentTime = range.from; }}
        onPlay={(e) => { const v = e.currentTarget; if (!cutting && range.to != null && v.currentTime >= range.to - 0.05) v.currentTime = range.from; }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (cutting || range.to == null || v.paused || v.seeking || v.currentTime < range.to) return;
          v.pause(); onEnded?.();
        }}
        className={`aspect-video w-full rounded-lg bg-black ${bare ? "lg:max-h-[calc(100dvh-13.75rem-var(--above,0rem))] group-data-[big]:max-h-[calc(100dvh-11.5rem)] group-data-[big]:lg:max-h-[calc(100dvh-8.25rem)]" : ""}`} />
    );
  } else if (yt) {
    body = (
      <iframe className="aspect-video w-full rounded-lg"
        src={`https://www.youtube-nocookie.com/embed/${yt}?start=${Math.floor(event.t_start_s)}&end=${Math.ceil(event.t_end_s)}&autoplay=${autoPlay ? 1 : 0}&rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen title={event.title ?? "Clip"} />
    );
  } else {
    const why: Record<string, string> = {
      pending: "Waiting for your Mac to cut this clip.", cutting: "Your Mac is cutting this clip now.",
      no_film: "Link the game film to cut this clip.", error: "The Mac couldn't cut this clip.",
    };
    body = <div className="flex aspect-video items-center justify-center rounded-lg bg-black/50 p-6 text-center muted">{err ?? why[event.clip_status] ?? "Loading…"}</div>;
  }

  const seek = (s: number, play = false) => {
    const v = video.current;
    if (!v) return;
    v.pause(); v.currentTime = s;
    if (play) void v.play().catch(() => {});
  };
  const trimButton = (look: string) => canTrim && url && !cutting && (
    <button type="button" className={look} title="Set where this clip starts and ends" onClick={() => { video.current?.pause(); setTrimming(event.id); }}>{trim ? "Trimmed" : "Trim"}</button>
  );
  const trimBar = cutting && url && (
    <TrimBar key={event.id} event={event} trim={trim} video={video} onSeek={seek} onDone={(t) => {
      setTrimming(null);
      if (t === undefined) return;
      setSaved({ on: event, trim: t });
      seek(playRange(event, t).from);
      router.refresh();
    }} />
  );

  if (bare) {
    return (
      <div className="relative">
        {body}
        {trimBar}
        <div className="mt-1.5 hidden flex-wrap items-baseline gap-2 px-1 group-data-[big]:max-lg:flex">
          <span className="font-semibold">{event.title}</span>
          <span className="font-mono text-xs text-white/60">{fmtTime(event.t_event_s ?? event.t_start_s)}</span>
          {trimButton("ml-auto text-xs text-white/70 hover:text-white")}
          {url && (
            <button type="button" className={`${canTrim ? "" : "ml-auto "}text-xs text-white/70 hover:text-white`} onClick={() => setSlow(!slow)}>
              {slow ? "Normal speed" : "Slow (0.5x)"}
            </button>
          )}
        </div>
        {url && (
          <span className="absolute top-2 right-2 flex gap-1.5 group-data-[big]:max-lg:hidden">
          {trimButton(`rounded-lg bg-black/60 px-2.5 py-1.5 text-xs font-semibold hover:bg-black/80 ${trim ? "text-accent" : "text-white"}`)}
          <button type="button" aria-pressed={slow} title={onStep && "D"} onClick={() => setSlow(!slow)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${slow ? "bg-accent text-black" : "bg-black/60 text-white hover:bg-black/80"}`}>
            Slow
          </button>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {body}
      {trimBar}
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold">{event.title}</span>
        <span className="font-mono text-xs text-white/60">{fmtTime(event.t_event_s ?? event.t_start_s)}</span>
        {trimButton("ml-auto text-xs text-white/70 hover:text-white")}
        {url && (
          <button className={`${canTrim ? "" : "ml-auto "}text-xs text-white/70 hover:text-white`} onClick={() => setSlow(!slow)}>
            {slow ? "Normal speed" : "Slow (0.5x)"}
          </button>
        )}
      </div>
      {event.note && <p className="text-sm text-white/80">{event.note}</p>}
    </div>
  );
}
