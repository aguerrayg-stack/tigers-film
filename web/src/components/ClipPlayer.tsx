"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import type { ClipEvent } from "@/lib/types";
import { useClipLinks } from "./ClipLinks";

export type FilmInfo = { film_source: string | null; film_url: string | null };

function youtubeId(url: string | null) {
  return url ? /(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(url)?.[1] ?? null : null;
}

/** Plays one clip. Uses the cut clip when it exists, otherwise the YouTube film between the clip's times. */
export default function ClipPlayer({ event, film, onEnded, autoPlay, bare = false }: {
  event: ClipEvent | null; film: FilmInfo | null; onEnded?: () => void; autoPlay?: boolean;
  /** Film only, because the page shows who scored and when somewhere else. On a phone the big view does show them, under the film. */ bare?: boolean;
}) {
  const links = useClipLinks();
  const [asked, setUrl] = useState<string | null>(null);
  const url = links ? links[event?.clip_path ?? ""] ?? null : asked;
  const [err, setErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (links || !event?.clip_path || event.clip_status !== "ready") return;
    createClient().storage.from("clips").createSignedUrl(event.clip_path, 60 * 60).then(({ data, error }) => {
      if (cancelled) return;
      setUrl(data?.signedUrl ?? null);
      setErr(error ? error.message : null);
    });
    return () => { cancelled = true; setUrl(null); setErr(null); };
  }, [links, event?.clip_path, event?.clip_status]);

  useEffect(() => { if (video.current) video.current.playbackRate = slow ? 0.5 : 1; }, [slow, url]);

  if (!event) return <div className="flex aspect-video items-center justify-center rounded-lg bg-black/50 muted">Pick a clip</div>;

  const yt = youtubeId(film?.film_source === "youtube" ? film.film_url : null);
  let body: React.ReactNode;
  if (event.clip_status === "ready" && url) {
    body = (
      <video ref={video} key={url} src={url} controls playsInline autoPlay={autoPlay} onEnded={onEnded}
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

  if (bare) {
    return (
      <div className="relative">
        {body}
        <div className="mt-1.5 hidden flex-wrap items-baseline gap-2 px-1 group-data-[big]:max-lg:flex">
          <span className="font-semibold">{event.title}</span>
          <span className="font-mono text-xs text-white/60">{fmtTime(event.t_event_s ?? event.t_start_s)}</span>
          {url && (
            <button type="button" className="ml-auto text-xs text-white/70 hover:text-white" onClick={() => setSlow(!slow)}>
              {slow ? "Normal speed" : "Slow (0.5x)"}
            </button>
          )}
        </div>
        {url && (
          <button type="button" aria-pressed={slow} onClick={() => setSlow(!slow)}
            className={`absolute top-2 right-2 group-data-[big]:max-lg:hidden rounded-lg px-2.5 py-1.5 text-xs font-semibold ${slow ? "bg-accent text-black" : "bg-black/60 text-white hover:bg-black/80"}`}>
            Slow
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {body}
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold">{event.title}</span>
        <span className="font-mono text-xs text-white/60">{fmtTime(event.t_event_s ?? event.t_start_s)}</span>
        {url && (
          <button className="ml-auto text-xs text-white/70 hover:text-white" onClick={() => setSlow(!slow)}>
            {slow ? "Normal speed" : "Slow (0.5x)"}
          </button>
        )}
      </div>
      {event.note && <p className="text-sm text-white/80">{event.note}</p>}
    </div>
  );
}
