"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtTime } from "@/lib/season";
import { countTags } from "@/lib/clipTags";
import type { ClipEvent } from "@/lib/types";
import ClipPlayer from "./ClipPlayer";
import Watch, { canWatch } from "./Watch";

type Item = { id: string; note: string | null; events: ClipEvent & { games: { opponent: string; game_date: string; film_source: string | null; film_url: string | null } } };

const KINDS = [["all", "All"], ["three", "Threes"], ["two", "Twos"], ["ft", "Free throws"]] as const;
type Kind = (typeof KINDS)[number][0];
const kindOf = (e: ClipEvent): Kind => (e.type === "ft_made" ? "ft" : e.points === 3 ? "three" : "two");

/** Plays clips one after another, with the list beside the film, split by game. */
export default function PlaylistPlayer({ items, isCoach, filters = false, names = false, tags = {} }: {
  items: Item[]; isCoach: boolean; /** Tag names by event id. */ tags?: Record<string, string[]>; /** One player's baskets: let them pick a game or a kind of shot. */ filters?: boolean; /** A whole team's baskets: put the scorer on each line. */ names?: boolean;
}) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [kind, setKind] = useState<Kind>("all");
  const [game, setGame] = useState("");
  const [tag, setTag] = useState("");
  const [watching, setWatching] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Each filter counts what the other two leave.
  const fits = (it: Item, skip?: "kind" | "tag") => (!game || it.events.game_id === game)
    && (skip === "kind" || kind === "all" || kindOf(it.events) === kind) && (skip === "tag" || !tag || !!tags[it.events.id]?.includes(tag));
  const shown = items.filter((it) => fits(it));
  const tagCounts = filters ? countTags(items.filter((it) => fits(it, "tag")).map((it) => it.events.id), tags) : [];
  if (tag && !tagCounts.some(([t]) => t === tag)) tagCounts.push([tag, 0]);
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
  const groups: { id: string; g: Item["events"]["games"]; from: number; list: Item[] }[] = [];
  shown.forEach((it, n) => {
    const last = groups.at(-1);
    if (last?.id === it.events.game_id) last.list.push(it); else groups.push({ id: it.events.game_id, g: it.events.games, from: n, list: [it] });
  });
  // One player's list doesn't need their name on every line.
  const title = (it: Item) => (names ? `${it.events.extra?.scorer_label ?? `#${it.events.jersey_read}`}, ${shot(it).toLowerCase()}` : shot(it));
  const shot = (it: Item) => {
    if (!filters) return it.events.title ?? "Clip";
    if (it.events.type === "ft_made") return (it.events.points ?? 1) > 1 ? `${it.events.points} free throws` : "Free throw";
    return it.events.points === 3 ? "Three" : it.events.extra?.play === "and_one" ? "And-one" : "Two";
  };

  const watchable = shown.filter((it) => canWatch(it.events));
  if (watching && watchable.length) {
    return (
      <Watch start={cur?.events.id} onClose={(id) => { setWatching(false); const n = shown.findIndex((it) => it.events.id === id); if (n >= 0) setI(n); }}
        clips={watchable.map((it) => ({
          event: it.events, tags: tags[it.events.id] ?? [],
          who: it.events.extra?.scorer_label ?? it.events.title ?? "Clip",
          detail: [`vs ${it.events.games.opponent}`, it.events.period ? (it.events.period > 4 ? "OT" : `Q${it.events.period}`) : "", it.note ?? ""].filter(Boolean).join(", "),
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
            {!!tags[cur.events.id]?.length && <p className="flex flex-wrap gap-1.5">{tags[cur.events.id].map((t) => <span key={t} className="chip">{t}</span>)}</p>}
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
              const n = items.filter((it) => fits(it, "kind") && (k === "all" || kindOf(it.events) === k)).length;
              return (k === "all" || n > 0 || kind === k) && (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setI(0); }} className={`seg px-2 ${kind === k ? "seg-on" : ""}`}>{label} <span className="opacity-70">{n}</span></button>
              );
            })}
          </div>
        )}
        {filters && tagCounts.length > 0 && (
          <select className="input" aria-label="Play type" value={tag} onChange={(e) => { setTag(e.target.value); setI(0); }}>
            <option value="">All play types</option>
            {tagCounts.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}
          </select>
        )}
        <div ref={list} className="min-h-0 overflow-y-auto rounded-2xl bg-panel p-2">
          {groups.map((gr) => (
            <div key={gr.from} className="pb-2">
              <p className="px-2 py-1.5 text-[13px] text-white/60">{gr.g.opponent}, {fmtDate(gr.g.game_date)}</p>
              <ol>
                {gr.list.map((it, k) => {
                  const n = gr.from + k, on = n === at;
                  return (
                    <li key={it.id}>
                      <button onClick={() => setI(n)} aria-current={on || undefined}
                        className={`flex w-full items-baseline gap-3 rounded-lg px-2 py-2 text-left text-sm ${on ? "bg-accent font-semibold text-black" : "hover:bg-white/5"}`}>
                        <span className={`w-5 tabular-nums ${on ? "" : "text-white/50"}`}>{n + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{title(it)}</span>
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
