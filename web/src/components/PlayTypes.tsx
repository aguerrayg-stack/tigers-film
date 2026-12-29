"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import { inGroup, isBasket, playGroups, tagInfo, type PlayGroup, type PlayTag, type TagRow } from "@/lib/playTags";
import type { TallyEventRow } from "@/lib/tallyMatch";
import type { ClipEvent, Game } from "@/lib/types";
import { useTags } from "@/lib/useTags";
import ClipPlayer from "./ClipPlayer";
import WatchAndTag from "./WatchAndTag";
import TagBar, { TagChips } from "./TagBar";

type Side = "us" | "opp";
const TEAM_KEY = "team";

/** How each team scored: baskets by play type, by player, with the clips behind every number. */
export default function PlayTypes({ game, events, plays, tagRows, teamTags, ourName, isCoach, shared = false }: {
  game: Game; events: ClipEvent[]; plays: TallyEventRow[]; tagRows: TagRow[]; teamTags: string[]; ourName: string; isCoach: boolean;
  /** On a scouting link: only the scouted team, to look at. */ shared?: boolean;
}) {
  const { tags, custom, toggle, error } = useTags(events, plays, tagRows, teamTags);
  const baskets = useMemo(() => events.filter(isBasket), [events]);
  const [side, setSide] = useState<Side>(() =>
    game.kind === "scouting" || !baskets.some((e) => e.side === "us") ? "opp" : "us");
  const [group, setGroup] = useState<PlayGroup | null>(null);
  const [player, setPlayer] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; name: string; n: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mine = baskets.filter((e) => e.side === side);
  const total = sum(mine);
  const scorer = (e: ClipEvent) => (e.confirmed_at && e.jersey_read ? e.extra?.scorer_label || `#${e.jersey_read}` : null);
  const keyOf = (e: ClipEvent) => (scorer(e) ? `#${e.jersey_read}` : TEAM_KEY);
  const groups = playGroups(mine.flatMap((e) => (tags.get(e.id) ?? []).map((t) => t.tag))).map((g) => {
    const hits = mine.filter((e) => inGroup(g.key, e, tags.get(e.id) ?? []));
    return { ...g, n: hits.length, pts: sum(hits) };
  });

  const players = new Map<string, { key: string; label: string; baskets: ClipEvent[] }>();
  for (const e of mine) {
    const key = keyOf(e);
    const p = players.get(key) ?? { key, label: scorer(e) ?? "Scorer not picked", baskets: [] };
    p.baskets.push(e);
    players.set(key, p);
  }
  const byPlayer = [...players.values()].sort((a, b) =>
    Number(a.key === TEAM_KEY) - Number(b.key === TEAM_KEY) || sum(b.baskets) - sum(a.baskets));
  const columns = groups.filter((g) => g.n > 0 && g.key !== "none");

  // A basket stays in the list while it is the one showing, so tagging it doesn't make it vanish.
  const inList = (e: ClipEvent) => (!group || inGroup(group, e, tags.get(e.id) ?? [])) && (!player || keyOf(e) === player);
  const list = mine.filter((e) => inList(e) || e.id === sel);
  const current = list.find((e) => e.id === sel) ?? list[0] ?? null;
  const at = current ? list.indexOf(current) : -1;
  const next = at >= 0 && at < list.length - 1 ? () => setSel(list[at + 1].id) : undefined;
  const pickFrom = (g: PlayGroup | null, p: string | null) => { setGroup(g); setPlayer(p); setSel(null); setSaved(null); setMsg(null); };

  const teamName = side === "us" ? ourName : game.opponent;
  const listName = [player && player !== TEAM_KEY ? players.get(player)?.label : null, group ? groups.find((g) => g.key === group)?.label ?? tagInfo(group as PlayTag).label : "All baskets"]
    .filter(Boolean).join(": ");

  async function makePlaylist() {
    const clips = mine.filter(inList);
    if (!clips.length) return;
    setBusy(true); setMsg(null); setSaved(null);
    const supabase = createClient();
    const date = new Date(game.game_date + "T12:00:00").toLocaleDateString("en-US", { month: "numeric", day: "numeric" });
    const name = `${teamName}: ${listName}, ${side === "us" ? `vs ${game.opponent}` : `vs ${ourName}`} ${date}`;
    try {
      const { data: old, error: e0 } = await supabase.from("playlists").select("id").eq("team_id", game.team_id).eq("name", name).limit(1);
      if (e0) throw e0;
      let id = old?.[0]?.id as string | undefined;
      if (id) {
        const { error: e1 } = await supabase.from("playlist_items").delete().eq("playlist_id", id);
        if (e1) throw e1;
      } else {
        const { data, error: e1 } = await supabase.from("playlists").insert({ team_id: game.team_id, name, description: "Made from the Play types page." }).select("id").single();
        if (e1) throw e1;
        id = data.id as string;
      }
      const { error: e2 } = await supabase.from("playlist_items").insert(clips.map((e, i) => ({ playlist_id: id, event_id: e.id, position: i })));
      if (e2) throw e2;
      setSaved({ id, name, n: clips.length });
    } catch (e) {
      setMsg(`Couldn't make the playlist: ${(e as { message?: string }).message ?? e}`);
    } finally { setBusy(false); }
  }

  if (!baskets.length) {
    return (
      <section className="card space-y-1">
        <h2 className="text-lg font-semibold">Play types</h2>
        <p className="muted">Play types go on made baskets, and this game has none yet. Link the film, then press Find made baskets on the Setup tab.</p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">How {teamName} scored</h2>
          {!shared && <div className="ml-auto flex gap-1 text-sm" role="group" aria-label="Team">
            {(game.kind === "scouting" ? ["opp", "us"] as Side[] : ["us", "opp"] as Side[]).map((s) => (
              <button key={s} aria-pressed={side === s} onClick={() => { setSide(s); pickFrom(null, null); }}
                className={`rounded-lg px-3 py-1.5 ${side === s ? "bg-accent font-semibold text-black" : "bg-white/5 hover:bg-white/10"}`}>
                {s === "us" ? ourName : game.opponent}
              </button>
            ))}
          </div>}
        </div>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {groups.filter((g) => !shared || g.key !== "none").map((g) => (
            <li key={g.key}>
              <button disabled={!g.n} aria-pressed={group === g.key} onClick={() => pickFrom(group === g.key ? null : g.key, null)}
                className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition disabled:opacity-40 ${group === g.key ? "bg-accent/20" : "enabled:hover:bg-white/5"}`}>
                <span className="flex-1 sm:w-36 sm:flex-none">{g.label}</span>
                <span className="hidden h-2 flex-1 overflow-hidden rounded-full bg-white/5 sm:block">
                  <span className={`block h-full rounded-full ${g.key === "none" ? "bg-white/25" : "bg-accent"}`} style={{ width: `${total ? (g.pts / total) * 100 : 0}%` }} />
                </span>
                <span className="w-14 text-right font-mono tabular-nums">{g.pts} pts</span>
                <span className="w-20 text-right font-mono text-xs whitespace-nowrap text-white/55 tabular-nums">{g.n} score{g.n === 1 ? "" : "s"}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted">{total} points found on film in {mine.length} scores. One basket can count in more than one row.</p>
      </section>

      {columns.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="mb-2 font-semibold">Points by player</h2>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-white/60">
              <tr><th className="py-1 pr-3">Player</th><th className="px-2 text-right">All</th>
                {columns.map((c) => <th key={c.key} className="px-2 text-right whitespace-nowrap">{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {byPlayer.map((p) => (
                <tr key={p.key} className="border-t border-line">
                  <td className="py-1 pr-3 whitespace-nowrap">
                    <button className={`hover:text-accent ${player === p.key ? "text-accent" : ""} ${p.key === TEAM_KEY ? "text-white/60" : ""}`}
                      onClick={() => pickFrom(null, player === p.key && !group ? null : p.key)}>{p.label}</button>
                  </td>
                  <td className="px-2 text-right font-mono tabular-nums">{sum(p.baskets)}</td>
                  {columns.map((c) => {
                    const hits = p.baskets.filter((e) => inGroup(c.key, e, tags.get(e.id) ?? []));
                    return (
                      <td key={c.key} className="px-2 text-right font-mono tabular-nums">
                        {hits.length ? <button className="hover:text-accent" aria-label={`${p.label}, ${c.label}: ${sum(hits)} points, show clips`} onClick={() => pickFrom(c.key, p.key)}>{sum(hits)}</button>
                          : <span className="text-white/25">–</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{listName} <span className="muted">({mine.filter(inList).length})</span></h2>
          {(group || player) && <button className="text-sm text-accent hover:underline" onClick={() => pickFrom(null, null)}>Show all</button>}
          {isCoach && <button className="btn ml-auto" disabled={busy || !mine.some(inList)} onClick={makePlaylist}>Make playlist</button>}
        </div>
        {saved && <p className="text-sm text-win">Saved {saved.n} clip{saved.n === 1 ? "" : "s"} to <Link className="underline" href={`/playlists/${saved.id}`}>{saved.name}</Link>.</p>}
        {(msg || error) && <p role="alert" className="text-sm text-amber-200">{msg ?? error}</p>}
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <WatchAndTag tagging={!shared} film={<ClipPlayer event={current} film={game} autoPlay={!!sel} />}
            position={list.length ? `${at + 1} of ${list.length}` : ""} onPrev={at > 0 ? () => setSel(list[at - 1].id) : undefined} onNext={next}>
            {current && <TagBar event={current} tags={tags.get(current.id) ?? []} custom={custom} isCoach={isCoach}
              onToggle={(t) => { setSel(current.id); void toggle(current.id, t); }} onNext={next} />}
          </WatchAndTag>
          <ul className="max-h-[460px] space-y-1 overflow-auto">
            {list.map((e) => (
              <li key={e.id}>
                <button onClick={() => setSel(e.id)}
                  className={`flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded px-2 py-1.5 text-left text-sm ${e.id === current?.id ? "bg-accent/20" : "hover:bg-white/5"}`}>
                  <span className="w-6 text-xs text-white/50">Q{e.period ?? "?"}</span>
                  <span className="w-12 font-mono text-xs text-white/60">{fmtTime(e.t_event_s ?? e.t_start_s)}</span>
                  <span className="w-7 font-semibold">+{e.points}</span>
                  <span className="min-w-36 flex-1 truncate">{scorer(e) ?? <span className="text-white/50">{teamName}</span>}</span>
                  <TagChips tags={tags.get(e.id) ?? []} />
                </button>
              </li>
            ))}
            {!list.length && <li className="muted">No baskets here.</li>}
          </ul>
        </div>
      </section>
    </div>
  );
}

function sum(list: ClipEvent[]) { return list.reduce((s, e) => s + (e.points ?? 0), 0); }
