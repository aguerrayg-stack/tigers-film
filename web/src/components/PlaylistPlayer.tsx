"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/season";
import { assistText } from "@/lib/assists";
import { oncePerFoul, withFoul } from "@/lib/fouls";
import { DEFENSE, FOULED, fitsTags, GROUP_ORDER, groupsOf, tagGroups } from "@/lib/tagGroups";
import type { ClipEvent } from "@/lib/types";
import { useClipUrls } from "./ClipLinks";
import ClipPlayer from "./ClipPlayer";
import TagPicker from "./TagPicker";
import Thumb from "./Thumb";
import Watch, { canWatch } from "./Watch";

type Item = { id: string; note: string | null; events: ClipEvent & { games: { opponent: string; game_date: string; film_source: string | null; film_url: string | null } } };

const KINDS = [["all", "Any shot"], ["three", "Threes"], ["two", "Twos"]] as const;
const CHIP = "shrink-0 rounded-lg border px-3 py-1.5 text-sm whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";
const ON = "border-accent bg-accent font-semibold text-black", OFF = "border-line hover:border-accent/60";
const GROUP_BY = [["game", "Game"], ["play", "Play type"], ["shot", "Shot"], ["quarter", "Quarter"], ["player", "Player"]] as const;
type GroupBy = (typeof GROUP_BY)[number][0];
type Kind = (typeof KINDS)[number][0];
const SHOTS = ["Threes", "Twos", FOULED];
/** Lists this short are easier to read with every folder open. */
const SHORT_LIST = 8;

/** The score right after a basket, the scorer's team first. Empty when the film's scoreboard gave none. */
const scoreAfter = ({ side, extra }: ClipEvent) => {
  const us = extra?.score_us, opp = extra?.score_opp;
  return us == null || opp == null ? "" : side === "opp" ? `${opp}-${us}` : `${us}-${opp}`;
};

/** Plays clips one after another, with the list beside the film, in folders by game, play type, shot, quarter or player. */
export default function PlaylistPlayer({ items: all, isCoach, filters = false, names = false, tags = {} }: {
  items: Item[]; isCoach: boolean; /** Tag names by event id. */ tags?: Record<string, string[]>; /** One player's baskets: let them pick a game or a kind of shot. */ filters?: boolean; /** A whole team's baskets: put the scorer on each line. */ names?: boolean;
}) {
  const router = useRouter();
  const { clips: items, fouled } = useMemo(() => oncePerFoul(all, (it) => it.events), [all]);
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [kind, setKind] = useState<Kind>("all");
  const [game, setGame] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  /** Clips ticked to watch by themselves, by item id. */
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const { urls, err: urlsErr } = useClipUrls(items.flatMap((it) => (canWatch(it.events) ? [it.events.clip_path!] : [])));
  // Opens by game, in the order they scored. Sorting any other way is up to the person watching.
  const [by, setBy] = useState<GroupBy>("game");
  const groupings = GROUP_BY.filter(([k]) => k !== "player" || names);
  /** Folders opened or closed by hand. The rest: the one that's playing is open. */
  const [folders, setFolders] = useState<Record<string, boolean>>({});
  const [watching, setWatching] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null), film = useRef<HTMLDivElement>(null);
  const tagsOf = (it: Item) => withFoul(tags[it.events.id] ?? [], fouled.has(it.events.id));
  const isKind = (it: Item, k: Kind) => k === "all" || (it.events.type !== "ft_made" && (it.events.points === 3) === (k === "three"));
  // Each filter counts what the others leave.
  const fits = (it: Item, skip?: "kind" | "tag") => (!game || it.events.game_id === game)
    && (skip === "kind" || isKind(it, kind)) && (skip === "tag" || fitsTags(tagsOf(it), picked));
  const quarter = (it: Item) => (!it.events.period ? "No quarter" : it.events.period > 4 ? "Overtime" : `Quarter ${it.events.period}`);
  // The folders a clip is in. Only play types can be more than one: a putback off a drive is in both.
  const headings = (it: Item) => (by === "play" ? groupsOf(tagsOf(it), picked) : [oneHeading(it)]);
  const oneHeading = (it: Item) => (by === "shot" ? (it.events.type === "ft_made" ? FOULED : isKind(it, "three") ? "Threes" : "Twos")
    : by === "quarter" ? quarter(it)
    : by === "player" ? it.events.extra?.scorer_label ?? `#${it.events.jersey_read}` : `${it.events.games.opponent}, ${fmtDate(it.events.games.game_date)}`);
  const left = items.filter((it) => fits(it));
  // In group order, and in the order they came inside a group: they play in the order they're listed.
  const heads = [...new Set(left.flatMap(headings))];
  if (by === "play") heads.sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b));
  if (by === "shot") heads.sort((a, b) => SHOTS.indexOf(a) - SHOTS.indexOf(b));
  if (by === "quarter") heads.sort((a, b) => Number(a === "No quarter") - Number(b === "No quarter") || (a === "Overtime" ? 1 : b === "Overtime" ? -1 : a.localeCompare(b)));
  if (by === "player") heads.sort((a, b) => left.filter((it) => oneHeading(it) === b).length - left.filter((it) => oneHeading(it) === a).length);
  const rows = filters ? heads.flatMap((h) => left.filter((it) => headings(it).includes(h)).map((it) => ({ it, head: h }))) : left.map((it) => ({ it, head: oneHeading(it) }));
  const shown = rows.map((r) => r.it);
  const at = Math.min(i, shown.length - 1);
  const cur = shown[at];

  // Keep the clip that's playing in view, without scrolling the page.
  useEffect(() => {
    const el = list.current, on = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !on) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.top < a.top || b.bottom > a.bottom) el.scrollTop += b.top - a.top - a.height / 3;
  }, [cur?.id, at]);

  if (!items.length) return <p className="rounded-2xl bg-panel p-4 muted">This playlist is empty. Add clips from a game&apos;s Film tab.</p>;

  async function removeItem(id: string) {
    const { error } = await createClient().from("playlist_items").delete().eq("id", id);
    setMsg(error ? error.message : null);
    router.refresh();
  }

  const games = [...new Map(items.map((it) => [it.events.game_id, it.events.games])).entries()];
  const groups: { name: string; from: number; list: Item[] }[] = [];
  rows.forEach(({ it, head: name }, n) => {
    const last = groups.at(-1);
    if (last?.name === name) last.list.push(it); else groups.push({ name, from: n, list: [it] });
  });
  const allTags = filters ? items.map(tagsOf) : [];
  // One player's list doesn't need their name on every line.
  const title = (it: Item) => (names && by !== "player" ? `${it.events.extra?.scorer_label ?? `#${it.events.jersey_read}`}, ${shot(it).toLowerCase()}` : shot(it));
  const shot = (it: Item) => {
    if (!filters) return it.events.title ?? "Clip";
    if (it.events.type === "ft_made") return FOULED;
    return (it.events.points === 3 && it.events.extra?.play !== "and_one" ? "Three" : "Two") + (fouled.has(it.events.id) ? ", fouled" : "");
  };

  // Picked clips play in the order they're listed, then any a filter is hiding.
  const picks = [...new Set([...shown, ...items])].filter((it) => ticked.has(it.id));
  const tick = (id: string) => setTicked((was) => { const now = new Set(was); if (!now.delete(id)) now.add(id); return now; });
  const tickAll = (ids: string[], on: boolean) => setTicked((was) => { const now = new Set(was); for (const id of ids) if (on) now.add(id); else now.delete(id); return now; });

  /** The folder that's playing. */
  const playing = groups.findLast((g) => g.from <= at);
  const foldable = filters && groups.length > 1;
  const isOpen = (name: string) => !foldable || (folders[name] ?? (left.length <= SHORT_LIST || playing?.name === name));
  const allOpen = groups.every((g) => isOpen(g.name));
  // What's in a closed folder: its tags, or the play types when it's not sorted by those.
  const inside = (name: string, list: Item[]) => tagGroups(list.map(tagsOf)).filter((g) => g.name !== DEFENSE && g.name !== FOULED)
    .flatMap((g): [string, number][] => (by === "play" ? (g.name === name ? g.tags : []) : [[g.name, g.n]]))
    .sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n})`).join(", ");
  // Moving into another folder opens it, and leaves the last one as it was so the list doesn't jump.
  const go = (n: number) => {
    const from = rows[at]?.head, to = rows[n]?.head;
    if (from && to && from !== to) setFolders((was) => ({ ...was, [from]: isOpen(from), [to]: true }));
    setI(n);
  };
  // In full screen, skip clips that aren't cut yet: they have no film to show there.
  const step = (by: 1 | -1) => {
    let n = at + by;
    if (document.fullscreenElement) while (shown[n] && !canWatch(shown[n].events)) n += by;
    if (shown[n]) go(n);
  };
  // One tap on a play type watches just those. Its tags come from every clip, so a filter never hides part of it.
  const kinds = tagGroups(allTags).filter((g) => g.name !== DEFENSE);
  const chosen = kinds.find((g) => g.tags.length === picked.length && g.tags.every(([t]) => picked.includes(t)));
  const rest = filters ? items.filter((it) => fits(it, "tag")).map(tagsOf) : [];
  const more = [game, kind !== "all", picked.length > 0 && !chosen].filter(Boolean).length;
  // On a phone the list is under the film: bring the film back up.
  const play = (n: number) => { go(n); if (window.innerWidth < 1024) film.current?.scrollIntoView({ behavior: "smooth" }); };
  const restart = () => { setFolders({}); setI(0); };
  const pick = (t: string[]) => { setPicked(t); restart(); };

  const watchable = (picks.length ? picks : [...new Set(shown)]).filter((it) => canWatch(it.events));
  if (watching && watchable.length) {
    return (
      <Watch start={cur?.events.id} onClose={(id) => { setWatching(false); const n = cur?.events.id === id ? at : shown.findIndex((it) => it.events.id === id); if (n >= 0) go(n); }}
        clips={watchable.map((it) => ({
          event: it.events, tags: tagsOf(it),
          who: it.events.extra?.scorer_label ?? it.events.title ?? "Clip",
          detail: [`vs ${it.events.games.opponent}`, it.events.period ? (it.events.period > 4 ? "OT" : `Q${it.events.period}`) : "", filters ? scoreAfter(it.events) : "", assistText(it.events), it.note ?? ""].filter(Boolean).join(", "),
          group: filters ? headings(it)[0] : undefined,
        }))} />
    );
  }

  return (
    // The row of play types takes its height from the film, so the buttons under it stay on a laptop screen.
    <div className={`space-y-3 ${filters ? "[--above:3.25rem]" : ""}`}>
      {filters && (
        <div className="flex items-start gap-2">
          {choosing ? <p className="flex-1 self-center text-sm text-white/65">Take several play types, leave out a tag, or narrow it down.</p> : <div role="group" aria-label="Watch a play type" className="-mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1 py-0.5 lg:flex-wrap">
            <button type="button" aria-pressed={!picked.length} onClick={() => pick([])} className={`${CHIP} ${picked.length ? OFF : ON}`}>All <span className="opacity-70">{rest.length}</span></button>
            {kinds.map((g) => (
              <button key={g.name} type="button" aria-pressed={chosen === g} onClick={() => pick(chosen === g ? [] : g.tags.map(([t]) => t))} className={`${CHIP} ${chosen === g ? ON : OFF}`}>
                {g.name} <span className="opacity-70">{rest.filter((t) => g.tags.some(([x]) => t.includes(x))).length}</span>
              </button>
            ))}
          </div>}
          <button type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)} className={`btn-ghost shrink-0 py-1.5 ${more ? "border-accent text-accent" : ""}`}>
            Filter{more ? ` (${more})` : ""}<span aria-hidden="true" className="text-white/50">{choosing ? "▴" : "▾"}</span>
          </button>
        </div>
      )}
      {filters && choosing && (
        <div className="grid gap-4 rounded-2xl bg-panel p-4 md:grid-cols-[14rem_minmax(0,1fr)]">
          <div className="space-y-2">
            {games.length > 1 && (
              <select className="input" aria-label="Game" value={game} onChange={(e) => { setGame(e.target.value); restart(); }}>
                <option value="">All games</option>
                {games.map(([id, g]) => <option key={id} value={id}>{g.opponent}, {fmtDate(g.game_date)}</option>)}
              </select>
            )}
            <select className="input" aria-label="Kind of shot" value={kind} onChange={(e) => { setKind(e.target.value as Kind); restart(); }}>
              {KINDS.map(([k, label]) => <option key={k} value={k}>{label} ({items.filter((it) => fits(it, "kind") && isKind(it, k)).length})</option>)}
            </select>
            {more > 0 && <button type="button" className="btn-ghost w-full justify-center" onClick={() => { setGame(""); setKind("all"); pick([]); }}>Clear filters</button>}
          </div>
          <TagPicker all={allTags} left={rest} picked={picked} onPick={pick} />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div ref={film} className="min-w-0 scroll-mt-16 space-y-3">
          {cur ? (
            <>
              <ClipPlayer place={at} event={cur.events} film={cur.events.games} autoPlay={auto} bare onStep={step} onEnded={() => auto && step(1)}
                src={urls ? urls.get(cur.events.clip_path ?? "") : urlsErr ? undefined : null} />
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn-ghost" disabled={at === 0} title="Left arrow" onClick={() => go(at - 1)}>Back</button>
                <button className="btn" disabled={at === shown.length - 1} title="Right arrow" onClick={() => go(at + 1)}>Next</button>
                {watchable.length > 0 && !picks.length && <button type="button" className="btn-ghost" title="Keys, here and in full screen. Space: play or pause. Arrows: next or last clip. Z: back 5 seconds. V: ahead 5 seconds. D: slow." onClick={() => setWatching(true)}>Watch full screen</button>}
                <p className="min-w-0 px-1 text-sm"><b>{title(cur)}</b> {filters && scoreAfter(cur.events) && <b className="tabular-nums">{scoreAfter(cur.events)}</b>} <span className="text-white/60">vs {cur.events.games.opponent}, {by === "play" && foldable && playing ? `${at - playing.from + 1} of ${playing.list.length} in ${playing.name}` : `${at + 1} of ${shown.length}`}{assistText(cur.events) && `. ${assistText(cur.events)}`}</span></p>
                <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Play one after another</label>
                {isCoach && <button className="text-sm text-white/60 hover:text-loss" onClick={() => removeItem(cur.id)}>Remove from playlist</button>}
              </div>
              {tagsOf(cur).length > 0 && <p className="flex flex-wrap gap-1.5">{tagsOf(cur).map((t) => <span key={t} className="chip">{t}</span>)}</p>}
              {cur.note && <p className="text-accent">{cur.note}</p>}
              {msg && <p role="alert" className="text-sm text-amber-200">{msg}</p>}
            </>
          ) : <p className="rounded-2xl bg-panel p-4 muted">No clips like that. Pick another play type, or clear the filters.</p>}
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl lg:overflow-hidden bg-panel lg:max-h-[calc(100dvh-9rem-var(--above,0rem))]">
          <div className={`flex min-h-12 items-center gap-2 rounded-t-2xl border-b bg-panel px-3 py-1.5 text-sm ${picks.length ? "border-accent max-lg:sticky max-lg:top-[3.2rem] max-lg:z-10" : "border-line"}`}>
            {picks.length ? (
              <>
                <b className="mr-auto">{picks.length} picked</b>
                <button type="button" className="btn-ghost py-1.5" onClick={() => setTicked(new Set())}>Clear</button>
                <button type="button" className="btn py-1.5" disabled={!watchable.length} onClick={() => setWatching(true)}>Watch picked</button>
              </>
            ) : filters ? (
              <div role="group" aria-label="Group clips by" className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
                {groupings.map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={by === k} onClick={() => { setBy(k); restart(); }} className={`seg flex-1 px-2 text-[13px] ${by === k ? "seg-on" : ""}`}>{label}</button>
                ))}
              </div>
            ) : <span className="text-white/60">Tap a clip to play it, or tick a few to watch together.</span>}
          </div>
          {foldable && (
            <div className="flex items-center justify-between gap-2 px-4 pt-2 text-[13px] text-white/55">
              <span>{groups.length} folders, {left.length} clips</span>
              <button type="button" className="rounded px-1 py-1 hover:text-white focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none" onClick={() => setFolders(Object.fromEntries(groups.map((g) => [g.name, !allOpen])))}>{allOpen ? "Close all" : "Open all"}</button>
            </div>
          )}
          <div ref={list} className="min-h-0 overflow-y-auto p-2">
            {groups.map((gr) => (
              <div key={foldable ? gr.name : gr.from} className={foldable ? "border-b border-line/60 last:border-0" : "pb-2"}>
                {foldable ? (
                  <div className="flex items-center rounded-lg hover:bg-white/5">
                    <button type="button" aria-expanded={isOpen(gr.name)} onClick={() => setFolders((was) => ({ ...was, [gr.name]: !isOpen(gr.name) }))}
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
                      <svg viewBox="0 0 12 12" aria-hidden="true" className={`h-3 w-3 shrink-0 text-white/50 transition-transform ${isOpen(gr.name) ? "rotate-90" : ""}`}><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-semibold ${playing === gr ? "text-accent" : ""}`}>{gr.name}</span>
                        {!isOpen(gr.name) && inside(gr.name, gr.list) && <span className="line-clamp-2 text-xs text-white/50">{inside(gr.name, gr.list)}</span>}
                      </span>
                      <span className="text-sm text-white/60 tabular-nums">{gr.list.length}</span>
                    </button>
                    <label className="flex h-12 w-11 shrink-0 cursor-pointer items-center justify-center">
                      <input type="checkbox" className="h-5 w-5 accent-accent" aria-label={`Pick all of ${gr.name}`} checked={gr.list.every((it) => ticked.has(it.id))}
                        ref={(el) => { if (el) el.indeterminate = gr.list.some((it) => ticked.has(it.id)) && !gr.list.every((it) => ticked.has(it.id)); }}
                        onChange={(e) => tickAll(gr.list.map((it) => it.id), e.target.checked)} />
                    </label>
                  </div>
                ) : <p className="flex px-2 py-1.5 text-[13px] font-semibold text-white/70"><span className="min-w-0 flex-1 truncate">{gr.name}</span><span className="font-normal text-white/50 tabular-nums">{gr.list.length}</span></p>}
                {isOpen(gr.name) && <ol className={foldable ? "pb-2" : ""}>
                  {gr.list.map((it, k) => {
                    const n = gr.from + k, on = n === at;
                    return (
                      <li key={it.id} className={`flex items-center rounded-lg ${on ? "bg-white/10" : "hover:bg-white/5"}`}>
                        <button onClick={() => play(n)} aria-current={on || undefined} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 text-left text-sm">
                          <Thumb event={it.events} url={urls?.get(it.events.clip_path ?? "")} className={`w-24 ${on ? "ring-2 ring-accent" : ""}`} />
                          <span className="min-w-0 flex-1">
                            <span className={`flex gap-2 font-semibold ${on ? "text-accent" : ""}`}><span className="min-w-0 flex-1 truncate">{title(it)}</span>{filters && scoreAfter(it.events) && <span className="shrink-0 tabular-nums"><span className="sr-only">Score </span>{scoreAfter(it.events)}</span>}</span>
                            {filters && <span className="line-clamp-1 text-[13px] text-white/65">{tagsOf(it).filter((t) => t !== FOULED).join(", ")}</span>}
                            <span className="block truncate text-xs text-white/45">{by !== "game" && games.length > 1 ? `vs ${it.events.games.opponent}, ` : ""}{it.events.period ? `${it.events.period > 4 ? "OT" : `Q${it.events.period}`} ` : ""}{fmtTime(it.events.t_event_s ?? it.events.t_start_s)}{assistText(it.events) && `, ${assistText(it.events)}`}</span>
                          </span>
                        </button>
                        <label className="flex h-14 w-11 shrink-0 cursor-pointer items-center justify-center">
                          <input type="checkbox" className="h-5 w-5 accent-accent" checked={ticked.has(it.id)} onChange={() => tick(it.id)} aria-label={`Pick ${title(it)}, ${fmtTime(it.events.t_event_s ?? it.events.t_start_s)}`} />
                        </label>
                      </li>
                    );
                  })}
                </ol>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
