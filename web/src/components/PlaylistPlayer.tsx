"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/season";
import { oncePerFoul, withFoul } from "@/lib/fouls";
import { FOULED, fitsTags, GROUP_ORDER, mainGroup, pickedLabel, tagGroups } from "@/lib/tagGroups";
import type { ClipEvent } from "@/lib/types";
import ClipPlayer from "./ClipPlayer";
import TagPicker from "./TagPicker";
import Watch, { canWatch } from "./Watch";

type Item = { id: string; note: string | null; events: ClipEvent & { games: { opponent: string; game_date: string; film_source: string | null; film_url: string | null } } };

const KINDS = [["all", "All"], ["three", "Threes"], ["two", "Twos"], ["foul", "Fouled"]] as const;
type GroupBy = "play" | "game" | "player";
type Kind = (typeof KINDS)[number][0];

/** Plays clips one after another, with the list beside the film, grouped by play type, game or player. */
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
  // Play types once most clips have one. A playlist the coach put in order keeps its order.
  const [by, setBy] = useState<GroupBy>(() => (filters && items.filter((it) => tags[it.events.id]?.length).length * 2 > items.length ? "play" : "game"));
  const [watching, setWatching] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const tagsOf = (it: Item) => withFoul(tags[it.events.id] ?? [], fouled.has(it.events.id));
  // An and-one is a two and a foul.
  const isKind = (it: Item, k: Kind) => k === "all" || (k === "foul" ? fouled.has(it.events.id) : it.events.type !== "ft_made" && (it.events.points === 3) === (k === "three"));
  // Each filter counts what the others leave.
  const fits = (it: Item, skip?: "kind" | "tag") => (!game || it.events.game_id === game)
    && (skip === "kind" || isKind(it, kind)) && (skip === "tag" || fitsTags(tagsOf(it), picked));
  const heading = (it: Item) => (by === "play" ? mainGroup(tagsOf(it), picked)
    : by === "player" ? it.events.extra?.scorer_label ?? `#${it.events.jersey_read}` : `${it.events.games.opponent}, ${fmtDate(it.events.games.game_date)}`);
  const left = items.filter((it) => fits(it));
  // In group order, and in the order they came inside a group: they play in the order they're listed.
  const heads = [...new Set(left.map(heading))];
  if (by === "play") heads.sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b));
  if (by === "player") heads.sort((a, b) => left.filter((it) => heading(it) === b).length - left.filter((it) => heading(it) === a).length);
  const shown = filters ? heads.flatMap((h) => left.filter((it) => heading(it) === h)) : left;
  const at = Math.min(i, shown.length - 1);
  const cur = shown[at];

  // Keep the clip that's playing in view, without scrolling the page.
  useEffect(() => {
    const el = list.current, on = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !on) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.top < a.top || b.bottom > a.bottom) el.scrollTop += b.top - a.top - a.height / 3;
  }, [cur?.id]);

  if (!items.length) return <p className="rounded-2xl bg-panel p-4 muted">This playlist is empty. Add clips from a game&apos;s Film tab.</p>;

  async function removeItem(id: string) {
    const { error } = await createClient().from("playlist_items").delete().eq("id", id);
    setMsg(error ? error.message : null);
    router.refresh();
  }

  const games = [...new Map(items.map((it) => [it.events.game_id, it.events.games])).entries()];
  const groups: { name: string; from: number; list: Item[] }[] = [];
  shown.forEach((it, n) => {
    const last = groups.at(-1), name = heading(it);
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

  const under = (it: Item) => [...tagsOf(it).filter((t) => t !== FOULED), by !== "game" && games.length > 1 ? `vs ${it.events.games.opponent}` : ""].filter(Boolean).join(", ");

  const watchable = shown.filter((it) => canWatch(it.events));
  if (watching && watchable.length) {
    return (
      <Watch start={cur?.events.id} onClose={(id) => { setWatching(false); const n = shown.findIndex((it) => it.events.id === id); if (n >= 0) setI(n); }}
        clips={watchable.map((it) => ({
          event: it.events, tags: tagsOf(it),
          who: it.events.extra?.scorer_label ?? it.events.title ?? "Clip",
          detail: [`vs ${it.events.games.opponent}`, it.events.period ? (it.events.period > 4 ? "OT" : `Q${it.events.period}`) : "", it.note ?? ""].filter(Boolean).join(", "),
          group: filters ? heading(it) : undefined,
        }))} />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-3">
        {cur ? (
          <>
            <ClipPlayer event={cur.events} film={cur.events.games} autoPlay={auto} bare onEnded={() => auto && at < shown.length - 1 && setI(at + 1)} />
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-ghost" disabled={at === 0} onClick={() => setI(at - 1)}>Back</button>
              <button className="btn" disabled={at === shown.length - 1} onClick={() => setI(at + 1)}>Next</button>
              {watchable.length > 0 && <button type="button" className="btn-ghost" onClick={() => setWatching(true)}>Watch full screen</button>}
              <p className="min-w-0 px-1 text-sm"><b>{title(cur)}</b> <span className="text-white/60">vs {cur.events.games.opponent}, {at + 1} of {shown.length}</span></p>
              <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Play one after another</label>
              {isCoach && <button className="text-sm text-white/60 hover:text-loss" onClick={() => removeItem(cur.id)}>Remove from playlist</button>}
            </div>
            {tagsOf(cur).length > 0 && <p className="flex flex-wrap gap-1.5">{tagsOf(cur).map((t) => <span key={t} className="chip">{t}</span>)}</p>}
            {cur.note && <p className="text-accent">{cur.note}</p>}
            {msg && <p role="alert" className="text-sm text-amber-200">{msg}</p>}
          </>
        ) : <p className="rounded-2xl bg-panel p-4 muted">No clips like that. Pick another game, shot or play type.</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-2 lg:max-h-[calc(100dvh-9rem)]">
        {filters && games.length > 1 && (
          <select className="input" aria-label="Game" value={game} onChange={(e) => { setGame(e.target.value); setI(0); }}>
            <option value="">All games</option>
            {games.map(([id, g]) => <option key={id} value={id}>{g.opponent}, {fmtDate(g.game_date)}</option>)}
          </select>
        )}
        {filters && (
          <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Kind of shot">
            {KINDS.map(([k, label]) => {
              const n = items.filter((it) => fits(it, "kind") && isKind(it, k)).length;
              return (k === "all" || n > 0 || kind === k) && (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setI(0); }} className={`seg px-2 ${kind === k ? "seg-on" : ""}`}>{label} <span className="opacity-70">{n}</span></button>
              );
            })}
          </div>
        )}
        {filters && (
          <div className="flex gap-2">
            <select className="input min-w-0 flex-1" aria-label="Group clips by" value={by} onChange={(e) => { setBy(e.target.value as GroupBy); setI(0); }}>
              <option value="play">Grouped by play type</option>
              <option value="game">Grouped by game</option>
              {names && <option value="player">Grouped by player</option>}
            </select>
            <button type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)} className={`btn-ghost min-w-0 max-w-[55%] ${picked.length ? "border-accent text-accent" : ""}`}>
              <span className="truncate">{pickedLabel(picked, tagGroups(allTags)) || "Play types"}</span><span aria-hidden="true" className="text-white/50">{choosing ? "▴" : "▾"}</span>
            </button>
          </div>
        )}
        {filters && choosing && (
          <div className="shrink-0 rounded-2xl bg-panel p-3 lg:max-h-[45dvh] lg:overflow-y-auto">
            <TagPicker all={allTags} left={items.filter((it) => fits(it, "tag")).map(tagsOf)} picked={picked} onPick={(t) => { setPicked(t); setI(0); }} />
          </div>
        )}
        <div ref={list} className="min-h-0 overflow-y-auto rounded-2xl bg-panel p-2">
          {groups.map((gr) => (
            <div key={gr.from} className="pb-2">
              <p className="flex px-2 py-1.5 text-[13px] font-semibold text-white/70"><span className="min-w-0 flex-1 truncate">{gr.name}</span><span className="font-normal text-white/50 tabular-nums">{gr.list.length}</span></p>
              <ol>
                {gr.list.map((it, k) => {
                  const n = gr.from + k, on = n === at;
                  return (
                    <li key={it.id}>
                      <button onClick={() => setI(n)} aria-current={on || undefined}
                        className={`flex w-full items-baseline gap-3 rounded-lg px-2 py-2 text-left text-sm ${on ? "bg-accent font-semibold text-black" : "hover:bg-white/5"}`}>
                        <span className={`w-5 tabular-nums ${on ? "" : "text-white/50"}`}>{n + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{title(it)}</span>
                          {filters && under(it) && <span className={`block truncate text-[13px] font-normal ${on ? "text-black/70" : "text-white/55"}`}>{under(it)}</span>}
                        </span>
                        <span className={`tabular-nums ${on ? "text-black/70" : "text-white/50"}`}>{it.events.period ? `${it.events.period > 4 ? "OT" : `Q${it.events.period}`}  ` : ""}{fmtTime(it.events.t_event_s ?? it.events.t_start_s)}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
