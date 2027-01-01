"use client";

import { useEffect, useRef, useState } from "react";
import type { ClipEvent } from "@/lib/types";
import { fitsTags, pickedLabel, tagGroups } from "@/lib/tagGroups";
import { useClipUrls } from "./ClipLinks";
import Thumb from "./Thumb";
import TagPicker from "./TagPicker";
import Draw, { type Mark } from "./Draw";
import ScoreLine from "./ScoreLine";
import { jump, playRange } from "@/lib/trim";
import { scoreAt, type ScorePoint } from "@/lib/scoring";

/** One clip to watch: who scored, the situation, and its tags, ready to read off the screen. */
export type WatchClip = { event: ClipEvent; who: string; detail: string; tags: string[]; /** Heading it goes under in the list, when the clips come grouped. */ group?: string };

type Side = "us" | "opp";
/** A whole game's scoring: the clips are both teams' baskets, and the score builds on the film. */
export type GameScoring = { line: ScorePoint[]; names: Record<Side, string>; /** Whose baskets to open on. */ side: Side };

const SPEEDS = [1, 0.5, 0.25];
const HIDE_MS = 2500;

/** Clips the full-screen player can show: the ones already cut. */
export const canWatch = (e: ClipEvent) => e.clip_status === "ready" && !!e.clip_path;

/**
 * Film and nothing else: the clip fills the screen with the scorer and tags on it, and plays on to
 * the next one. The buttons fade while it plays. For reviewing film, or showing it to the team.
 */
export default function Watch({ clips, start, onClose, onEdit, scoring }: {
  clips: WatchClip[]; /** Clip to open on. */ start?: string | null; /** Closed, on this clip. */ onClose: (id: string | null) => void;
  /** Coach: leave the player to change this clip's tags. */ onEdit?: (id: string) => void;
  scoring?: GameScoring;
}) {
  const box = useRef<HTMLDivElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  // Links for every clip at once, so the next one is ready before this one ends.
  const { urls, err } = useClipUrls(clips.map((c) => c.event.clip_path!));
  const [id, setId] = useState<string | null>(start && clips.some((c) => c.event.id === start) ? start : scoring ? null : clips[0]?.event.id ?? null);
  const [picked, setPicked] = useState<string[]>([]);
  const [who, setWho] = useState("");
  /** Whose baskets play, when it's a whole game's scoring. */
  const [side, setSide] = useState<Side | "both">(scoring?.side ?? "both");
  const [panel, setPanel] = useState(false);
  const [info, setInfo] = useState(true);
  const [repeat, setRepeat] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState({ at: 0, of: 0 });
  /** Film size while drawing on a paused frame, else null. Marks go when the film moves on. */
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [awake, setAwake] = useState(true);
  const sleep = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pool = scoring && side !== "both" ? clips.filter((c) => c.event.side === side) : clips;
  const list = pool.filter((c) => fitsTags(c.tags, picked) && (!who || c.who === who));
  const at = Math.max(0, list.findIndex((c) => c.event.id === id));
  const cur = list[at] as WatchClip | undefined;
  const next = list[at + 1] as WatchClip | undefined;
  const curId = cur?.event.id ?? null;
  // A trimmed clip plays only the part the coach kept.
  const { from, to } = cur ? playRange(cur.event) : { from: 0, to: null };

  // Take over the screen. Safari on iPhone can't, so there it covers the page instead.
  const close = useRef(() => {});
  useEffect(() => { close.current = () => onClose(curId); });
  useEffect(() => {
    const el = box.current, scroll = document.body.style.overflow;
    let entered = false;
    el?.requestFullscreen?.().then(() => { entered = true; }).catch(() => {});
    const onScreen = () => { if (entered && !document.fullscreenElement) close.current(); };
    document.addEventListener("fullscreenchange", onScreen);
    document.body.style.overflow = "hidden";
    el?.focus();
    return () => {
      document.removeEventListener("fullscreenchange", onScreen);
      document.body.style.overflow = scroll;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  // Play the clip that's showing from its start, and rest the others.
  useEffect(() => {
    for (const [k, v] of videos.current) if (k !== curId) v.pause();
    const v = curId ? videos.current.get(curId) : null;
    if (!v) return;
    v.currentTime = from;
    setTime({ at: from, of: v.duration || 0 });
    void v.play().catch(() => {});
  }, [curId, urls, from]);
  useEffect(() => { for (const v of videos.current.values()) v.playbackRate = speed; }, [speed, curId, urls]);

  function wake() {
    setAwake(true);
    if (sleep.current) clearTimeout(sleep.current);
    sleep.current = setTimeout(() => setAwake(false), HIDE_MS);
  }
  useEffect(() => {
    sleep.current = setTimeout(() => setAwake(false), HIDE_MS);
    return () => { if (sleep.current) clearTimeout(sleep.current); };
  }, []);

  const video = () => (curId ? videos.current.get(curId) : undefined);
  const go = (n: number) => { const c = list[n]; if (c) setId(c.event.id); };
  const toggle = () => { const v = video(); if (v?.paused) { if (to != null && v.currentTime >= to - 0.05) v.currentTime = from; void v.play().catch(() => {}); } else v?.pause(); };
  const again = () => { const v = video(); if (v) { v.currentTime = from; void v.play().catch(() => {}); } };
  const finish = () => { if (repeat) again(); else if (next) setId(next.event.id); else video()?.pause(); };
  const stopDrawing = () => { setFrame(null); setMarks([]); };
  const draw = () => {
    const v = video();
    if (frame) return stopDrawing();
    if (!v?.videoWidth) return;
    v.pause(); setPanel(false);
    setFrame({ w: v.videoWidth, h: v.videoHeight });
  };
  const skip = (by: number) => { const v = video(); if (!v) return; if (frame) stopDrawing(); jump(v, by, { from, to }); };
  const slower = () => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]);
  const pickTags = (t: string[]) => { setPicked(t); setId(null); };
  const pickSide = (x: Side | "both") => { setSide(x); setPicked([]); setWho(""); setId(null); };
  const pickWho = (w: string) => { setWho(w); setId(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const undo = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z";
      if ((e.metaKey || e.ctrlKey || e.altKey) && !undo) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, select")) return;
      const k = e.key.toLowerCase();
      // A slide clicker sends Page Down and Page Up.
      const act: Record<string, () => void> = {
        " ": toggle, arrowright: () => go(at + 1), pagedown: () => go(at + 1), n: () => go(at + 1), arrowleft: () => go(at - 1), pageup: () => go(at - 1),
        r: again, s: slower, d: slower, v: () => skip(5), t: () => setInfo((x) => !x), c: () => { if (!frame) setPanel((x) => !x); }, m: draw,
        // While drawing, Z takes back the last mark.
        z: () => { if (frame || undo) setMarks((m) => m.slice(0, -1)); else skip(-5); }, escape: () => (frame ? stopDrawing() : onClose(curId)),
      };
      if (!act[k] || (e.repeat && !["arrowright", "arrowleft", "z", "v"].includes(k))) return;
      e.preventDefault();
      act[k](); wake();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const count = (pick: (c: WatchClip) => string[], from: WatchClip[]) => {
    const n = new Map<string, number>();
    for (const c of from) for (const k of pick(c)) n.set(k, (n.get(k) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const label = [who, pickedLabel(picked, tagGroups(pool.map((c) => c.tags)))].filter(Boolean).join(", ");
  const whoCounts = count((c) => [c.who], pool.filter((c) => fitsTags(c.tags, picked)));
  const lead: Side = side === "both" ? scoring?.side ?? "us" : side, other: Side = lead === "us" ? "opp" : "us";
  // The score on the film changes when the basket goes in, not when the clip starts.
  // A trim can stop before the scoreboard catches up, so the last second counts the basket too.
  const filmAt = cur ? cur.event.t_start_s + time.at : 0;
  const score = scoring && cur ? scoreAt(scoring.line, to != null && time.at >= to - 1 ? Math.max(filmAt, cur.event.t_event_s ?? 0) : filmAt) : null;
  const quarter = cur?.event.period;
  const show = awake || paused || panel;
  const btn = "grid h-11 min-w-11 place-items-center rounded-xl px-3 text-sm font-semibold text-white transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-30";
  const on = "bg-accent text-black hover:bg-accent";

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Full-screen film" onPointerMove={(e) => { if (e.pointerType === "mouse") wake(); }}
      className={`fixed inset-0 z-50 flex bg-black text-white outline-none ${show ? "" : "cursor-none"}`}>
      <div className="relative min-w-0 flex-1 overflow-hidden"
        onPointerUp={(e) => {
          if ((e.target as HTMLElement).closest("[data-controls]")) return;
          // A finger brings the buttons back first; a second tap pauses.
          if (e.pointerType !== "mouse" && !show) return wake();
          toggle(); wake();
        }}>
        {[cur, next].map((c) => {
          const url = c && urls?.get(c.event.clip_path!);
          if (!c || !url) return null;
          const live = c.event.id === curId, key = c.event.id;
          return (
            <video key={key} src={url} preload="auto" playsInline aria-hidden={!live}
              ref={(el) => { if (el) videos.current.set(key, el); else videos.current.delete(key); }}
              onPlay={() => { if (live) { setPaused(false); stopDrawing(); } }} onPause={() => live && setPaused(true)}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (!live) return;
                setTime({ at: v.currentTime, of: v.duration || 0 });
                if (to != null && !v.paused && !v.seeking && v.currentTime >= to) finish();
              }}
              onEnded={() => { if (live) finish(); }}
              className={`absolute inset-0 h-full w-full object-contain ${live ? "" : "invisible"}`} />
          );
        })}
        {(!urls || !cur) && <p className="absolute inset-0 grid place-items-center p-6 text-center text-white/70">{err ?? (urls ? "No clips like that. Pick another play type or player." : "Loading film…")}</p>}

        {cur && (info || score) && (
          <div className={`pointer-events-none absolute left-3 max-w-[80%] rounded-xl bg-black/65 px-4 py-2.5 sm:top-5 sm:left-5 ${score ? "top-16 sm:max-w-[70%]" : "top-3"}`} aria-live="polite">
            {score && (
              <p className={`flex flex-wrap items-baseline gap-x-4 ${info ? "mb-2 border-b border-white/20 pb-2" : ""}`}>
                {([lead, other] as const).map((s) => (
                  <span key={s} className={`flex items-baseline gap-2 ${s === lead ? "" : "text-white/65"}`}>
                    <span className="text-sm font-semibold sm:text-base">{scoring!.names[s]}</span><b className="text-3xl tracking-tight tabular-nums sm:text-4xl">{score[s]}</b>
                  </span>
                ))}
                {quarter && <span className="text-sm text-white/75">{quarter > 4 ? "OT" : `Q${quarter}`}</span>}
              </p>
            )}
            {info && (
              <>
                <p className="text-xl font-bold tracking-tight sm:text-2xl">{cur.who} <Points c={cur} /></p>
                {cur.detail && <p className="text-sm text-white/75">{cur.detail}</p>}
                {cur.tags.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {cur.tags.map((t) => <li key={t} className="rounded-md bg-accent px-2 py-0.5 text-sm font-semibold text-black sm:text-base">{t}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        <div data-controls className={`absolute top-3 right-3 z-10 flex gap-1 rounded-xl bg-black/65 transition-opacity sm:top-5 sm:right-5 ${show ? "" : "pointer-events-none opacity-0"}`}>
          {onEdit && cur && <button type="button" className={btn} onClick={() => onEdit(cur.event.id)}>Edit tags</button>}
          <button type="button" className={btn} onClick={() => onClose(curId)}>Close</button>
        </div>

        {frame && <Draw size={frame} marks={marks} onChange={setMarks} onDone={stopDrawing} onPlay={toggle} />}

        <div data-controls hidden={!!frame} className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pt-12 pb-3 transition-opacity sm:px-5 ${show ? "" : "pointer-events-none opacity-0"}`}>
          {scoring && <ScoreLine line={scoring.line} clips={new Set(list.map((c) => c.event.id))} current={curId} names={scoring.names} lead={lead} onPick={(x) => { setId(x); wake(); }} />}
          <input type="range" aria-label="Place in the clip" min={from} max={to ?? (time.of || 1)} step={0.05} value={Math.min(time.at, to ?? (time.of || 1))}
            onChange={(e) => { const v = video(); if (v) { v.currentTime = Number(e.target.value); setTime((t) => ({ ...t, at: v.currentTime })); } wake(); }}
            className="block h-5 w-full cursor-pointer accent-accent" />
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={btn} disabled={at === 0} onClick={() => go(at - 1)}>Back</button>
            <button type="button" className={`${btn} w-20`} disabled={!cur} onClick={toggle} title="Space">{paused ? "Play" : "Pause"}</button>
            <button type="button" className={btn} disabled={!cur} onClick={() => skip(-5)} aria-label="Back 5 seconds" title="Z">-5s</button>
            <button type="button" className={btn} disabled={!cur} onClick={() => skip(5)} aria-label="Ahead 5 seconds" title="V">+5s</button>
            <button type="button" className={btn} disabled={!next} onClick={() => go(at + 1)} title="Right arrow">Next</button>
            <span className="px-2 text-sm text-white/75 tabular-nums">{cur ? at + 1 : 0} of {list.length}</span>
            <span className="ml-auto" />
            <button type="button" className={btn} disabled={!cur} onClick={draw} title="M">Draw</button>
            <button type="button" className={btn} onClick={again} title="R">Replay</button>
            <button type="button" className={`${btn} ${repeat ? on : ""}`} aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>Loop</button>
            <button type="button" className={`${btn} ${speed < 1 ? on : ""}`} aria-label={`Speed ${speed}`} onClick={slower} title="D">{speed === 1 ? "Slow" : speed === 0.5 ? "1/2 speed" : "1/4 speed"}</button>
            <button type="button" className={`${btn} ${info ? "" : "text-white/50"}`} aria-pressed={info} onClick={() => setInfo(!info)} title="T">{info ? "Hide tags" : "Show tags"}</button>
            <button type="button" className={`${btn} max-w-64 ${label ? on : ""}`} aria-expanded={panel} onClick={() => setPanel(!panel)} title="C"><span className="max-w-full truncate">{label || "Choose clips"}</span></button>
          </div>
        </div>
      </div>

      {panel && (
        <aside data-controls aria-label="Choose clips" className="absolute inset-y-0 right-0 z-10 flex w-80 max-w-[85vw] flex-col gap-4 overflow-y-auto bg-panel p-4 md:static md:shrink-0">
          <div className="flex items-center"><h2 className="text-lg font-bold">Choose clips</h2><button type="button" className="btn-ghost ml-auto py-1.5" onClick={() => setPanel(false)}>Done</button></div>
          {scoring && (
            <div role="group" aria-label="Whose baskets" className="flex flex-wrap gap-1 text-sm">
              {([[scoring.side, scoring.names[scoring.side]], [scoring.side === "us" ? "opp" : "us", scoring.names[scoring.side === "us" ? "opp" : "us"]], ["both", "Both teams"]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={side === k} onClick={() => pickSide(k)} className={`seg ${side === k ? "seg-on" : ""}`}>{label}</button>
              ))}
            </div>
          )}
          {whoCounts.length > 0 && (whoCounts.length > 1 || who) && (
            <label className="block text-sm"><span className="mb-1.5 block text-white/60">Player</span>
              <select className="input" value={who} onChange={(e) => pickWho(e.target.value)}>
                <option value="">Everyone</option>
                {whoCounts.map(([w, n]) => <option key={w} value={w}>{w} ({n})</option>)}
              </select>
            </label>
          )}
          <div>
            <p className="mb-1.5 text-sm text-white/60">Play type</p>
            <TagPicker all={pool.map((c) => c.tags)} left={pool.filter((c) => !who || c.who === who).map((c) => c.tags)} picked={picked} onPick={pickTags} />
          </div>
          <ol className="-mx-1">
            {list.map((c, n) => (
              <li key={c.event.id}>
                {c.group && c.group !== list[n - 1]?.group && <p className="px-2 pt-3 pb-1 text-[13px] font-semibold text-white/60">{c.group}</p>}
                <button type="button" aria-current={c.event.id === curId || undefined} onClick={() => setId(c.event.id)}
                  className={`flex w-full gap-3 rounded-lg px-2 py-2 text-left text-sm ${c.event.id === curId ? "bg-white/10" : "hover:bg-white/5"}`}>
                  <Thumb event={c.event} url={urls?.get(c.event.clip_path!)} className="w-20" />
                  <span className="min-w-0 flex-1"><span className="font-semibold">{c.who} <Points c={c} /></span><span className="block truncate text-white/55">{c.tags.join(", ") || c.detail}</span></span>
                </button>
              </li>
            ))}
          </ol>
        </aside>
      )}
    </div>
  );
}

/** "+2", unless it's a coach clip with no points, a foul (one clip can stand for two free throws) or the title already says it. */
function Points({ c }: { c: WatchClip }) {
  return c.event.points && c.event.type !== "ft_made" && !c.who.includes("+") ? <span className="text-accent">+{c.event.points}</span> : null;
}
