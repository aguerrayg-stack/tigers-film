"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { assistsFromTally, assistText, passer, type Assist } from "@/lib/assists";
import { fmtTime } from "@/lib/season";
import StatCheck from "@/components/StatCheck";
import type { HudlMake } from "@/lib/statCheck";
import { PLAYS, playOf, remaining, scorerByNumber, scorersFrom, suggest, type Scorer } from "@/lib/scorers";
import { zoneIdOf, type ZoneId } from "@/lib/zones";
import type { ClipEvent, EngineJob, EventExtra, Game, OppPlayer, Play, StatLine } from "@/lib/types";
import type { TagRow } from "@/lib/playTags";
import { useTags } from "@/lib/useTags";
import { matchScorers, type ScorerMatch } from "@/lib/scorerMatch";
import type { TallyEventRow } from "@/lib/tallyMatch";
import { zoneOf } from "@/lib/shots";
import AssistPicker from "./AssistPicker";
import ZonePicker, { zoneChange, zoneFromFilm, zoneOfClip } from "./ZonePicker";
import ClipPlayer from "./ClipPlayer";
import WatchAndTag from "./WatchAndTag";
import BasketStrip from "./BasketStrip";
import TagBar from "./TagBar";
import Watch, { canWatch } from "./Watch";
import { tagLabels } from "@/lib/clipTags";
import { oncePerFoul, withFoul } from "@/lib/fouls";
import { scoreLine } from "@/lib/scoring";
import { withoutTrim } from "@/lib/trim";
import { zoneUnread } from "@/lib/filmZones";

type Filter = "todo" | "us" | "opp" | "all" | "removed";

/** Something tapped on a clip that saves by itself: columns of the event, and facts in its extra. */
type Change = { cols?: Partial<ClipEvent>; extra: Partial<EventExtra> };

/** The last change, so one press of Undo can take it back. */
type LastAction =
  | { kind: "confirm"; id: string; label: string }
  | { kind: "reject"; id: string }
  | { kind: "split"; id: string; before: ClipEvent; newId: string }
  | { kind: "tally"; id: string; ids: string[] };

const PLAY_WORD: Record<Play, (pts: number | null) => string> = {
  fg: (p) => `+${p}`, ft_2of2: () => "2 of 2 FT", ft_1of2: () => "1 of 2 FT", ft_1of1: () => "FT", and_one: () => "and-one",
};

const SOURCE: Record<ScorerMatch["by"], string> = { tally: "Tiger Tally", both: "Tiger Tally", scoreboard: "Scoreboard", film: "Film", hudl: "Hudl" };

const NO_PLAYS: TallyEventRow[] = [];
const NO_ROSTER: OppPlayer[] = [];
const NO_TAGS: TagRow[] = [];
const NO_NAMES: string[] = [];

/**
 * Made baskets the Mac found on the scoreboard. The coach checks each clip, picks who
 * scored (the Tally suggests who), and the confirmed clips become player playlists.
 */
export default function MadeBaskets({ game, events: saved, stats, job, readJob = null, ourName, isCoach, plays = NO_PLAYS, hudl = [], oppRoster = NO_ROSTER, tagRows = NO_TAGS, teamTags = NO_NAMES, view = "film", switcher, openScoring = false }: {
  game: Game; events: ClipEvent[]; stats: StatLine[]; job: EngineJob | null; readJob?: EngineJob | null; ourName: string; isCoach: boolean;
  plays?: TallyEventRow[]; hudl?: HudlMake[]; oppRoster?: OppPlayer[]; tagRows?: TagRow[]; teamTags?: string[];
  /** The clips to watch and tag, or the buttons that find and fill in baskets. */ view?: "film" | "setup";
  /** Buttons that change between made baskets and missed shots. */ switcher?: React.ReactNode;
  /** Open on the whole game's scoring. */ openScoring?: boolean;
}) {
  const router = useRouter();
  /** Assists and zones tapped since the page loaded, so they show at once and go along with any other change to the clip. */
  const [taps, setTaps] = useState<Record<string, Change>>({});
  const allEvents = useMemo(() => saved.map((e) => {
    const t = taps[e.id];
    return t ? { ...e, ...t.cols, extra: { ...(e.extra ?? {}), ...t.extra } } : e;
  }), [saved, taps]);
  const tap = (id: string, c: Change) => setTaps((all) => ({ ...all, [id]: { cols: { ...all[id]?.cols, ...c.cols }, extra: { ...all[id]?.extra, ...c.extra } } }));
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const [filter, setFilter] = useState<Filter>(() => saved.some((e) => !e.confirmed_at && !e.extra?.rejected) ? "todo" : game.kind === "scouting" ? "opp" : "us");
  const [sel, setSel] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [watching, setWatching] = useState<"shown" | "scoring" | false>(openScoring && "scoring");
  const [last, setLast] = useState<LastAction | null>(null);
  const events = allEvents.filter((e) => !e.extra?.rejected);
  const removed = allEvents.filter((e) => e.extra?.rejected);

  const running = job?.status === "queued" || job?.status === "running";
  const reading = readJob?.status === "queued" || readJob?.status === "running";
  useEffect(() => {
    if (!running && !reading) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [running, reading, router]);

  const scorers = useMemo(() => scorersFrom(stats, game.opponent, oppRoster), [stats, game.opponent, oppRoster]);
  const { tags, custom, toggle, error: tagError } = useTags(allEvents, plays, tagRows, teamTags);
  const scouting = game.kind === "scouting";
  const tagged = useMemo(() => new Set([...tags].filter(([, t]) => t.length).map(([id]) => id)), [tags]);
  const left = useMemo(() => remaining(scorers, events), [scorers, events]);
  const shown = filter === "removed" ? removed : events.filter((e) =>
    filter === "all" ? true : filter === "todo" ? !e.confirmed_at : e.side === filter);
  const current = allEvents.find((e) => e.id === sel && shown.includes(e)) ?? shown[0] ?? null;
  const at = current ? shown.indexOf(current) : -1;
  const next = at >= 0 && at < shown.length - 1 ? () => setSel(shown[at + 1].id) : undefined;
  const confirmed = events.filter((e) => e.confirmed_at).length;
  const matches = useMemo(() => new Map(matchScorers(allEvents, plays).map((m) => [m.eventId, m])), [allEvents, plays]);

  const tallyAssists = useMemo(() => assistsFromTally(allEvents, plays), [allEvents, plays]);

  const scorerFor = (m: ScorerMatch): Scorer => scorers.find((s) => s.side === m.side && s.jersey === m.jersey)
    ?? { key: `${m.side}:${m.jersey ?? ""}:${(m.name ?? "").toLowerCase()}`, side: m.side, label: m.jersey ? `#${m.jersey} ${m.name ?? ""}`.trim() : m.name ?? "Unknown",
      jersey: m.jersey, name: m.name, fg2: 0, fg3: 0, ft: 0 };

  /**
   * Fill in every basket the Tiger Tally or the scoreboard clearly accounts for: scorer, kind of make and shot spot.
   * Clips cut while the scoreboard was dark are re-cut around the time the Tally says the basket went in.
   */
  async function fillFromTally(auto = false) {
    const todo = events.filter((e) => !e.confirmed_at && matches.get(e.id)?.confident && !(auto && e.extra?.no_autofill));
    if (!todo.length) { if (!auto) setMsg("Nothing to fill: every basket the Tally, scoreboard or film is sure about is already done."); return; }
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    let recut = 0;
    for (const e of todo) {
      const m = matches.get(e.id)!;
      const s = scorerFor(m);
      const upd: Record<string, unknown> = {
        jersey_read: s.jersey, title: `${s.label} ${PLAY_WORD[m.play](e.points)}`,
        type: m.play.startsWith("ft") ? "ft_made" : "made_fg", confirmed_at: now, confirmed_by: user?.id ?? null,
        extra: { ...(e.extra ?? {}), scorer_key: s.key, scorer_label: s.label, play: m.play, scorer_by: m.by,
          ...(m.spot && (e.shot_x == null || e.extra?.shot_spot_by === "film") ? { shot_spot_by: "tally", shot_zone: undefined } : {}) },
      };
      const ev = e as ClipEvent & { shot_x?: number | null };
      if (m.spot && (ev.shot_x == null || e.extra?.shot_spot_by === "film")) Object.assign(upd, { shot_x: m.spot.x, shot_y: m.spot.y, zone: zoneOf(m.spot.x, m.spot.y) });
      const hidden = Number(e.extra?.board_hidden_s ?? 0);
      if (hidden > 4 && m.basketAt != null && Math.abs(m.basketAt - 10 - e.t_start_s) > 3) {
        Object.assign(upd, { t_start_s: Math.max(0, m.basketAt - 10), t_end_s: m.basketAt + 4, clip_status: "pending", extra: withoutTrim(upd.extra as ClipEvent["extra"]) });
        recut++;
      }
      const { error } = await supabase.from("events").update(upd).eq("id", e.id);
      if (error) { setBusy(false); setMsg(`Could not fill in the scorers: ${error.message}`); return; }
    }
    if (recut) {
      await supabase.from("games").update({ film_status: "waiting" }).eq("id", game.id);
      await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    }
    const left = events.filter((e) => !e.confirmed_at && e.side === "us").length - todo.filter((e) => e.side === "us").length;
    const bys = new Set(todo.map((e) => matches.get(e.id)!.by));
    const from = [
      bys.has("tally") || bys.has("both") ? "your Tiger Tally" : "",
      bys.has("scoreboard") || bys.has("both") ? "the scoreboard" : "",
      bys.has("film") ? "the film" : "",
      bys.has("hudl") ? "Hudl" : "",
    ].filter(Boolean).join(" and ");
    setLast({ kind: "tally", id: todo[0].id, ids: todo.map((e) => e.id) });
    setBusy(false);
    setMsg(`Filled ${todo.length} scorer${todo.length === 1 ? "" : "s"} from ${from}` +
      (recut ? `, and your Mac is re-cutting ${recut} clip${recut === 1 ? "" : "s"} where the scoreboard was dark` : "") +
      (left > 0 ? `. ${left} of ${scouting ? `${ourName}'s` : "our"} baskets still need a look.` : "."));
    router.refresh();
  }

  // Coaches: fill in the scorers as soon as the page has the made baskets and something that names them,
  // and again when the Mac finishes reading the film.
  const filled = useRef<string | null>(null);
  const fillRound = `${readJob?.id ?? ""}:${readJob?.status ?? ""}`;
  useEffect(() => {
    if (filled.current === fillRound || !isCoach || running || busy) return;
    if (!events.some((e) => !e.confirmed_at && !e.extra?.no_autofill && matches.get(e.id)?.confident)) return;
    const t = setTimeout(() => { filled.current = fillRound; void fillFromTally(true); }, 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load and per finished read
  }, [isCoach, plays.length, allEvents, running, fillRound, busy]);

  function nextAfter(id: string) {
    // Stay in the list the coach is working through.
    const todo = shown.filter((e) => !e.confirmed_at && e.id !== id);
    const i = shown.findIndex((e) => e.id === id);
    return todo.find((e) => shown.indexOf(e) > i) ?? todo[0] ?? null;
  }

  async function findMakes() {
    // Finding again replaces every basket that isn't confirmed, and its play types go with it.
    const lose = events.filter((e) => !e.confirmed_at && (e.extra?.assist || e.extra?.shot_spot_by === "zone" || e.extra?.trim || tags.get(e.id)?.some((t) => t.by === "coach"))).length;
    if (lose && !window.confirm(`You put play types, assists, zones or trims on ${lose} basket${lose === 1 ? "" : "s"} you haven't confirmed. Finding again starts those over. Go ahead?`)) return;
    setBusy(true); setMsg(null);
    const supabase = createClient();
    await supabase.from("games").update({ film_status: "waiting" }).eq("id", game.id);
    const { error } = await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "find_makes" });
    setBusy(false);
    if (error) setMsg(error.message);
    router.refresh();
  }

  /** Have the Mac read the shooter's jersey for every basket that has no scorer yet. */
  async function readScorers() {
    setBusy(true); setMsg(null);
    const { error } = await createClient().from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "read_scorers" });
    setBusy(false);
    if (error) setMsg(error.code === "23514" ? "Your database needs the newest update first: run 20261225000000_read_scorers.sql in Supabase." : error.message);
    router.refresh();
  }

  async function confirm(e: ClipEvent, s: Scorer | undefined, play: Play) {
    if (!s) return setMsg("Pick who scored first.");
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    await saving.current;
    const { ft_pair: _old, assist, ...rest } = e.extra ?? {};
    void _old;
    // Nobody assists a free throw, or their own basket.
    const keep = assist && !play.startsWith("ft") && !(assist !== "none" && assist.jersey === s.jersey);
    if (assist && !keep) tap(e.id, { extra: { assist: undefined } });
    const extra = { ...rest, ...(keep ? { assist } : {}), scorer_key: s.key, scorer_label: s.label, play };
    const what = play === "ft_2of2" ? "2 of 2 FT" : play === "ft_1of2" ? "1 of 2 FT" : play === "ft_1of1" ? "FT"
      : play === "and_one" ? "and-one" : `+${e.points}`;
    const { error } = await supabase.from("events").update({
      jersey_read: s.jersey, title: `${s.label} ${what}`,
      type: play.startsWith("ft") ? "ft_made" : "made_fg",
      confirmed_at: new Date().toISOString(), confirmed_by: user?.id ?? null, extra,
    }).eq("id", e.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    setLast({ kind: "confirm", id: e.id, label: s.label });
    setSel(nextAfter(e.id)?.id ?? null);
    router.refresh();
  }

  /** Save who made the pass or where the shot was, on top of whatever else is on the clip by then. */
  function setDetail(e: ClipEvent, c: Change) {
    const old = <T extends object>(from: T, keys: object) => Object.fromEntries(Object.keys(keys).map((k) => [k, from[k as keyof T]])) as Partial<T>;
    const before: Change = { ...(c.cols ? { cols: old(e, c.cols) } : {}), extra: old(e.extra ?? {}, c.extra) };
    setSel(e.id); setMsg(null);
    tap(e.id, c);
    saving.current = saving.current.then(async () => {
      const supabase = createClient();
      const { data, error: e1 } = await supabase.from("events").select("extra").eq("id", e.id).single();
      const { error: e2 } = e1 ? { error: e1 } : await supabase.from("events").update({ ...c.cols, extra: { ...(data.extra ?? {}), ...c.extra } }).eq("id", e.id);
      if (!e2) return;
      tap(e.id, before);
      setMsg(`Couldn't save that: ${e2.message}`);
    }).catch(() => { tap(e.id, before); setMsg("Couldn't save that. Check your internet and try again."); });
  }

  /** Re-cut the clip starting 15 s earlier, for when the basket happened before the clip starts. */
  async function earlier(e: ClipEvent) {
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const { error } = await supabase.from("events").update({
      t_start_s: Math.max(0, e.t_start_s - 15), clip_status: "pending", extra: withoutTrim(e.extra),
    }).eq("id", e.id);
    if (!error) {
      await supabase.from("games").update({ film_status: "waiting" }).eq("id", game.id);
      await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    }
    setBusy(false);
    setMsg(error ? error.message : "Your Mac is re-cutting that clip. It updates here in a minute.");
    router.refresh();
  }

  /**
   * A +4 or more is two scores in one clip. Keep the first in this clip and add the
   * second as its own event, cut 5 s longer so the second basket isn't cut off.
   */
  async function split(e: ClipEvent, first: number) {
    const second = (e.points ?? 0) - first;
    if (first < 1 || second < 1) return;
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const ex = e.extra ?? {};
    const sideKey = e.side === "us" ? "score_us" : "score_opp";
    const afterFirst = ex[sideKey] != null ? { ...ex, [sideKey]: (ex[sideKey] as number) - second } : ex;
    const { error } = await supabase.from("events").update({ points: first, type: first === 1 ? "ft_made" : "made_fg", title: null, extra: afterFirst })
      .eq("id", e.id);
    const { data: added, error: e2 } = error ? { data: null, error } : await supabase.from("events").insert({
      game_id: game.id, type: second === 1 ? "ft_made" : "made_fg", t_start_s: e.t_start_s, t_event_s: e.t_event_s,
      t_end_s: Number(e.t_end_s) + 5, period: e.period, side: e.side, points: second, source: "auto",
      confidence: e.confidence, clip_status: "pending", extra: { ...withoutTrim(ex), assist: undefined, shot_zone: undefined, shot_spot_by: undefined, film_zones: undefined },
    }).select("id").single();
    if (!e2 && added) {
      setLast({ kind: "split", id: e.id, before: e, newId: added.id });
      await supabase.from("games").update({ film_status: "waiting" }).eq("id", game.id);
      await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    }
    setBusy(false);
    setMsg(e2 ? e2.message : "Split in two. The second basket gets its own, longer clip in a minute.");
    router.refresh();
  }

  /** Take a scorer back, and keep it from being filled in again by itself. */
  async function unconfirm(e: ClipEvent) {
    await saving.current;
    await createClient().from("events").update({
      confirmed_at: null, confirmed_by: null, extra: { ...(e.extra ?? {}), no_autofill: true },
    }).eq("id", e.id);
  }

  async function undo(e: ClipEvent) {
    await unconfirm(e);
    router.refresh();
  }

  async function notABasket(e: ClipEvent) {
    setSel(nextAfter(e.id)?.id ?? null);
    await saving.current;
    await createClient().from("events").update({ extra: { ...(e.extra ?? {}), rejected: true } }).eq("id", e.id);
    setLast({ kind: "reject", id: e.id });
    router.refresh();
  }

  async function putBack(e: ClipEvent) {
    const { rejected: _r, ...rest } = e.extra ?? {};
    void _r;
    await createClient().from("events").update({ extra: rest }).eq("id", e.id);
    router.refresh();
  }

  /** Take back the last confirm, split or "Not a basket". */
  async function undoLast() {
    if (!last) return;
    setBusy(true);
    const supabase = createClient();
    const e = allEvents.find((x) => x.id === last.id);
    if (last.kind === "confirm" && e) await undo(e);
    if (last.kind === "reject" && e) await putBack(e);
    if (last.kind === "tally") {
      for (const x of allEvents.filter((q) => last.ids.includes(q.id))) await unconfirm(x);
    }
    if (last.kind === "split") {
      const b = last.before;
      await supabase.from("events").delete().eq("id", last.newId);
      await supabase.from("events").update({ points: b.points, type: b.type, title: b.title, extra: b.extra ?? null }).eq("id", b.id);
    }
    setSel(last.id);
    setLast(null);
    setBusy(false);
    router.refresh();
  }

  /** One playlist per scorer: "#2 Pep: made baskets vs McAllen 12/10". Rebuilt each time. */
  async function makePlaylists() {
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const groups = new Map<string, { label: string; items: ClipEvent[] }>();
    for (const e of events) {
      if (!e.confirmed_at || !e.extra?.scorer_key) continue;
      const g = groups.get(e.extra.scorer_key) ?? { label: e.extra.scorer_label ?? "Unknown", items: [] };
      g.items.push(e);
      groups.set(e.extra.scorer_key, g);
    }
    const date = new Date(game.game_date + "T12:00:00").toLocaleDateString("en-US", { month: "numeric", day: "numeric" });
    let made = 0;
    for (const { label, items } of groups.values()) {
      const name = `${label}: made baskets vs ${game.opponent} ${date}`;
      const { data: existing } = await supabase.from("playlists").select("id").eq("team_id", game.team_id).eq("name", name).maybeSingle();
      let id = existing?.id as string | undefined;
      if (id) await supabase.from("playlist_items").delete().eq("playlist_id", id);
      else {
        const { data, error } = await supabase.from("playlists").insert({
          team_id: game.team_id, name, description: `Found on the scoreboard and confirmed by the coach.`,
        }).select("id").single();
        if (error) { setBusy(false); return setMsg(error.message); }
        id = data.id;
      }
      const rows = items.sort((a, b) => a.t_start_s - b.t_start_s).map((e, i) => ({ playlist_id: id, event_id: e.id, position: i }));
      const { error } = await supabase.from("playlist_items").insert(rows);
      if (error) { setBusy(false); return setMsg(error.message); }
      made++;
    }
    setBusy(false);
    setMsg(made ? `Made ${made} playlists. Open Playlists to watch them.` : "Confirm some baskets first.");
  }

  const sideName = (e: ClipEvent) => (e.side === "us" ? ourName : game.opponent);
  const scoreAfter = (e: ClipEvent) =>
    e.extra?.score_us == null ? "" : scouting ? `${e.extra.score_opp}-${e.extra.score_us}` : `${e.extra.score_us}-${e.extra.score_opp}`;

  const jobNote = (
    <>
      {running && (
        <p className="text-sm text-sky-300">
          Your Mac is reading the scoreboard and cutting clips… {Math.round((job?.progress ?? 0) * 100)}%
        </p>
      )}
      {reading && !running && (
        <p className="text-sm text-sky-300">
          {readJob?.status === "queued" ? "Waiting for your Mac to start reading the film."
            : `Your Mac is reading jerseys and zones in the film… ${Math.round((readJob?.progress ?? 0) * 100)}%. This can take an hour or more. Keep it plugged in with the lid open; you can keep working here.`}
        </p>
      )}
    </>
  );
  const undoButton = isCoach && last && (
    <button className="btn-ghost" disabled={busy} onClick={undoLast}>
      ↶ Undo {last.kind === "confirm" ? `confirm (${last.label})` : last.kind === "split" ? "split"
        : last.kind === "tally" ? `fill (${last.ids.length})` : "\"Not a basket\""}
    </button>
  );
  const message = msg && <p role="status" className="text-sm text-amber-200">{msg}</p>;

  // Setup tab: everything the Mac and the Tally do to the baskets, and the check against the box score.
  if (view === "setup") {
    return (
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Made baskets <span className="muted">({confirmed}/{events.length} confirmed)</span></h2>
        <p className="muted">
          {events.length ? "The clips are on the Film tab. These run on your Mac or fill in from your Tally."
            : game.film_source === "mac" ? "No made baskets yet. Press Find made baskets and your Mac reads the scoreboard in the film."
            : "Link the game film from your Mac first."}
        </p>
        {isCoach && (
          <div className="flex flex-wrap gap-2">
            <button className={events.length ? "btn-ghost" : "btn"} disabled={busy || running || game.film_source !== "mac"} onClick={findMakes}>
              {events.length ? "Find again" : "Find made baskets"}
            </button>
            {events.some((e) => !e.confirmed_at || zoneUnread(e)) && game.film_source === "mac" && (
              <button className="btn-ghost" disabled={busy || running || reading} onClick={readScorers}
                title="Your Mac finds each shooter, reads their jersey number and sees which zone they shot from. It can take an hour or more.">
                {events.some((e) => !e.confirmed_at) ? "Read scorers and zones from film" : "Read zones from film"}
              </button>
            )}
            {(plays.length > 0 || events.some((e) => e.extra?.board_jersey || e.extra?.film_jersey)) && (
              <button className="btn-ghost" disabled={busy || running} onClick={() => fillFromTally()}>Fill in scorers</button>
            )}
            {confirmed > 0 && <button className="btn-ghost" disabled={busy} onClick={makePlaylists}>Make player playlists</button>}
            {undoButton}
          </div>
        )}
        {jobNote}
        {readJob && !reading && readJob.message && (events.some((e) => !e.confirmed_at) || /zone/.test(readJob.message)) && (
          <p className={`text-xs ${readJob.status === "error" ? "text-amber-300" : "text-white/60"}`}>{readJob.message}</p>
        )}
        {message}
        {events.length > 0 && !running && !scouting && <StatCheck events={allEvents} stats={stats} hudl={hudl} />}
      </section>
    );
  }

  const count = (f: Filter) => (f === "todo" ? events.length - confirmed : f === "all" ? events.length : f === "removed" ? removed.length : events.filter((e) => e.side === f).length);
  const filters: [Filter, string][] = [
    ...(scouting ? [["opp", game.opponent], ["us", ourName]] : [["us", ourName], ["opp", game.opponent]]) as [Filter, string][],
    ...(count("todo") || filter === "todo" ? [["todo", "To check"]] as [Filter, string][] : []),
    ["all", "All"],
    ...(removed.length ? [["removed", "Not baskets"]] as [Filter, string][] : []),
  ];
  const show = (f: Filter) => { setFilter(f); setSel(null); };

  // The scoring progression is every basket of the game, whatever the list is showing.
  const ordered = watching === "scoring" ? [...events].sort((a, b) => (a.t_event_s ?? a.t_start_s) - (b.t_event_s ?? b.t_start_s)) : shown;
  const { clips: once, fouled } = oncePerFoul(ordered, (e) => e);
  const watchable = once.filter(canWatch);
  // Takes the place of the tag buttons, whose keyboard letters would otherwise still be tagging.
  if (watching && watchable.length) {
    const run = watching === "scoring";
    // A basket of the other team isn't in this list, so show all of them.
    const leave = (id: string | null) => { setWatching(false); if (id && !shown.some((e) => e.id === id)) setFilter("all"); if (id) setSel(id); };
    return (
      <Watch start={run ? null : (watchable.find((e) => current && e.t_start_s >= current.t_start_s) ?? watchable.at(-1))?.id} onClose={leave} onEdit={isCoach ? leave : undefined}
        scoring={run ? { line: scoreLine(events), names: { us: ourName, opp: game.opponent }, side: filter === "us" || filter === "opp" ? filter : scouting ? "opp" : "us" } : undefined}
        clips={watchable.map((e) => ({
          event: e, who: (e.confirmed_at && e.extra?.scorer_label) || sideName(e), tags: withFoul(tagLabels(e, tags.get(e.id) ?? []), fouled.has(e.id)),
          detail: run ? assistText(e) : [e.period ? (e.period > 4 ? "OT" : `Q${e.period}`) : "", scoreAfter(e) && `score ${scoreAfter(e)}`, assistText(e)].filter(Boolean).join(", "),
        }))} />
    );
  }

  return (
    <section className="space-y-2" aria-label="Made baskets">
      {jobNote}
      <WatchAndTag film={<ClipPlayer event={current} film={game} autoPlay={!!sel} bare canTrim={isCoach} />}
        position={at >= 0 ? `${at + 1} of ${shown.length}` : ""} onPrev={at > 0 ? () => setSel(shown[at - 1].id) : undefined} onNext={next}
        strip={<BasketStrip baskets={shown} current={current?.id ?? null} tagged={tagged} onPick={setSel} />}
        below={
          <div className="flex flex-wrap items-center gap-2">
            {watchable.length > 0 && <button type="button" className="btn" onClick={() => setWatching("shown")}>Watch full screen</button>}
            {events.some(canWatch) && <button type="button" className="btn-ghost" title="Every basket of the game in order, with the score building on the film" onClick={() => setWatching("scoring")}>Scoring progression</button>}
            {!scouting && confirmed > 0 && <Link className="btn-ghost hidden lg:inline-flex" href="/playlists">Player playlists</Link>}
            {scouting && isCoach && <button className="btn-ghost hidden lg:inline-flex" disabled={busy || !confirmed} onClick={makePlaylists}>Make player playlists</button>}
            {undoButton}
            {message}
          </div>
        }
        top={<>
        {switcher}
        <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Which baskets">
          {filters.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => show(f)}
              className={`seg ${filter === f ? "seg-on" : f === "todo" && count(f) ? "text-amber-300" : ""}`}>
              {label} <span className="tabular-nums opacity-70">{count(f)}</span>
            </button>
          ))}
        </div>
        </>}>
        {current ? (
          <div className="flex flex-col gap-3 rounded-xl bg-panel p-3.5 group-data-[big]:gap-4 group-data-[big]:bg-transparent group-data-[big]:p-0">
<div className="space-y-3 group-data-[big]:order-last group-data-[big]:rounded-lg group-data-[big]:border group-data-[big]:border-line group-data-[big]:p-3">
            <Confirm key={current.id} e={current} scorers={scorers} left={left} pick={pick} setPick={setPick} position={`Basket ${at + 1} of ${shown.length}`}
              sideName={sideName(current)} scoreAfter={scoreAfter(current)} isCoach={isCoach} busy={busy} onConfirm={confirm} onUndo={undo} onDelete={notABasket} onEarlier={earlier} onSplit={split} onPutBack={putBack}
              tally={matches.get(current.id) ?? null} tallyScorer={(m) => scorerFor(m)}
              seen={numbersSeen(events, current.side)} tallyAssist={tallyAssists.get(current.id)} onAssist={(assist) => setDetail(current, { extra: { assist } })}
              zoneHint={spotZone(matches.get(current.id))} onZone={(z) => setDetail(current, zoneChange(z))} />
            </div>
            {!current.extra?.rejected && (
              <TagBar event={current} tags={tags.get(current.id) ?? []} custom={custom} isCoach={isCoach} onToggle={(t) => { setSel(current.id); void toggle(current.id, t); }} onNext={next} />
            )}
            {tagError && <p role="alert" className="text-sm text-amber-200">{tagError}</p>}
          </div>
        ) : (
          <div className="space-y-2 rounded-xl bg-panel p-3.5">
            <p className="font-semibold">{filter === "todo" ? "Every basket is checked." : "No baskets here."}</p>
            {filter === "todo" && <button className="btn-ghost" onClick={() => show(scouting ? "opp" : "us")}>Show {scouting ? game.opponent : ourName}&apos;s baskets</button>}
          </div>
        )}
        <div className="hidden space-y-2 group-data-[big]:block">{last?.kind === "confirm" && undoButton}{message}</div>
      </WatchAndTag>
    </section>
  );
}

const spotZone = (m: ScorerMatch | undefined) => (m?.spot ? zoneIdOf({ ...m.spot, zone: null }) : null);

/** Everyone named as a scorer or passer on one team's clips. */
function numbersSeen(events: ClipEvent[], side: ClipEvent["side"]): Scorer[] {
  if (!side) return [];
  return events.filter((e) => e.side === side).flatMap((e) => {
    const a = passer(e), named = e.confirmed_at && e.jersey_read;
    const name = (label?: string) => (label ?? "").replace(/^#\d+\s*/, "") || null;
    return [...(named ? [scorerByNumber(side, e.jersey_read!, name(e.extra?.scorer_label))] : []), ...(a ? [scorerByNumber(side, a.jersey, name(a.label))] : [])];
  });
}

function Confirm({ e, scorers, left, pick, setPick, sideName, scoreAfter, isCoach, busy, onConfirm, onUndo, onDelete, onEarlier, onSplit, onPutBack, tally, tallyScorer, position, seen, tallyAssist, onAssist, zoneHint, onZone }: {
  e: ClipEvent; scorers: Scorer[]; left: ReturnType<typeof remaining>; pick: Record<string, string>;
  setPick: (p: Record<string, string>) => void; sideName: string; scoreAfter: string; isCoach: boolean; busy: boolean;
  onConfirm: (e: ClipEvent, s: Scorer | undefined, play: Play) => void;
  onUndo: (e: ClipEvent) => void; onDelete: (e: ClipEvent) => void; onEarlier: (e: ClipEvent) => void;
  onSplit: (e: ClipEvent, first: number) => void; onPutBack: (e: ClipEvent) => void;
  tally: ScorerMatch | null; tallyScorer: (m: ScorerMatch) => Scorer; /** Where this basket is in the list. */ position: string;
  /** This team's players named on other clips, for a team with no roster. */ seen: Scorer[]; tallyAssist?: string; onAssist: (a: Assist | undefined) => void; zoneHint: ZoneId | null; onZone: (z: ZoneId | null) => void;
}) {
  const { likely: likelyAll, rest: restAll, best } = suggest(e, scorers, left);
  const fromTally = tally?.jersey ? tallyScorer(tally) : null;
  const likely = likelyAll.filter((s) => s.key !== fromTally?.key);
  const rest = restAll.filter((s) => s.key !== fromTally?.key);
  const options = fromTally && !scorers.some((s) => s.key === fromTally.key) ? [fromTally, ...scorers] : scorers;
  const chosenKey = pick[e.id] ?? fromTally?.key ?? best?.key ?? "";
  // Teams without a box score: the coach can type the number off the jersey.
  const [num, setNum] = useState("");
  const typed = /^\d{1,2}$/.test(num) && e.side
    ? options.find((s) => s.side === e.side && s.jersey === num) ?? scorerByNumber(e.side, num) : undefined;
  const byNumber = !scorers.some((s) => s.side === e.side && (s.fg2 || s.fg3 || s.ft) && s.jersey);
  const chosen = typed ?? options.find((s) => s.key === chosenKey);
  const plays = PLAYS[e.points ?? 0] ?? [];
  const [play, setPlay] = useState<Play>(() =>
    e.extra?.play ?? (tally && plays.some((p) => p.play === tally.play) ? tally.play : playOf(e)));
  const pts = e.points ?? 0;
  const splits = pts > 3 ? [2, 3, 1].filter((a) => pts - a >= 1 && pts - a <= 3) : [];
  const [first, setFirst] = useState(splits[0] ?? 2);
  const hidden = e.extra?.board_hidden_s ?? 0;
  const scorerNo = e.confirmed_at ? e.jersey_read : chosen?.jersey;
  const mates = [...new Map([...seen, ...scorers].filter((s) => s.side === e.side && s.jersey).map((s) => [s.jersey, s])).values()].filter((s) => s.jersey !== scorerNo);
  const isFt = e.confirmed_at ? e.type === "ft_made" : play.startsWith("ft") || pts === 1;
  const assist = isCoach && !isFt && e.side && !e.extra?.rejected && (
    <AssistPicker key={e.id} side={e.side} players={mates} value={e.extra?.assist} tally={tallyAssist === scorerNo ? undefined : tallyAssist} onPick={onAssist} />
  );
  const worth = (e.confirmed_at ? e.extra?.play : play) === "and_one" ? 2 : pts;
  const zone = isCoach && !isFt && e.side && !e.extra?.rejected && <ZonePicker key={`${e.id} zone`} value={zoneOfClip(e)} fromFilm={zoneFromFilm(e)} points={worth === 2 || worth === 3 ? worth : undefined} suggested={zoneHint} onPick={onZone} />;
  const kindLeft = (s: Scorer) => {
    const r = left.get(s.key);
    if (!r) return "";
    return e.points === 3 ? `${r.fg3} threes left` : e.points === 1 ? `${r.ft} FT left` : `${r.fg2} twos left`;
  };

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-white/60 group-data-[big]:lg:hidden">
            {position} · Q{e.period ?? "?"} · film {fmtTime(e.t_event_s)}{scoreAfter && ` · ${scoreAfter}`}
          </p>
          <p className="text-xl font-bold tracking-tight group-data-[big]:lg:text-lg group-data-[big]:lg:leading-snug">{e.confirmed_at && e.extra?.scorer_label ? e.extra.scorer_label : sideName}, +{e.points}</p>
        </div>
        {isCoach && e.confirmed_at && !e.extra?.rejected && (
          <button className="btn-ghost py-1.5" disabled={busy} title="Take back this scorer and pick again" onClick={() => onUndo(e)}>Change</button>
        )}
      </div>
      {hidden > 4 && (
        <p className="text-xs text-amber-300">The scoreboard was dark for {Math.round(hidden)} s before this, so the clip is longer than usual.</p>
      )}
      {(e.points ?? 0) > 3 && (
        <p className="text-xs text-amber-300">The score jumped by {e.points}, so this is probably two baskets in one clip.</p>
      )}
      {tally && !e.confirmed_at && !e.extra?.rejected && (
        <p className={`text-xs ${tally.confident ? "text-emerald-300" : "text-amber-300"}`}>
          {SOURCE[tally.by]}: {tally.jersey ? `#${tally.jersey}${tally.name ? ` ${tally.name}` : ""}` : "no match"}. {tally.why}
        </p>
      )}
      {e.extra?.rejected ? (
        <div className="flex items-center gap-3 text-sm">
          <span className="text-white/60">Marked as not a basket.</span>
          {isCoach && <button className="btn-ghost" onClick={() => onPutBack(e)}>Put back</button>}
        </div>
      ) : null}
      {isCoach && splits.length > 0 && !e.confirmed_at && !e.extra?.rejected && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Split into two baskets:</span>
          <select className="input w-auto" value={first} onChange={(ev) => setFirst(Number(ev.target.value))}>
            {splits.map((a) => <option key={a} value={a}>+{a} then +{pts - a}</option>)}
          </select>
          <button className="btn" disabled={busy} onClick={() => onSplit(e, first)}>Split</button>
        </div>
      )}
      {!e.extra?.rejected && !e.confirmed_at && isCoach ? (
        <div className="space-y-2">
          <div className="flex gap-2 group-data-[big]:lg:flex-wrap">
            <select className="input group-data-[big]:lg:basis-full" value={chosenKey} onChange={(ev) => setPick({ ...pick, [e.id]: ev.target.value })}>
              <option value="">Who scored?</option>
              {fromTally && (
                <optgroup label={`${SOURCE[tally?.by ?? "tally"]} says`}>
                  <option value={fromTally.key}>{fromTally.label}</option>
                </optgroup>
              )}
              {likely.length > 0 && (
                <optgroup label="Likely (from the Tally)">
                  {likely.map((s) => <option key={s.key} value={s.key}>{s.label} · {kindLeft(s)}</option>)}
                </optgroup>
              )}
              {rest.length > 0 && (
                <optgroup label={likely.length ? "Everyone else" : sideName}>
                  {rest.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </optgroup>
              )}
            </select>
            {byNumber && (
              <input className="input w-16 shrink-0 font-mono" inputMode="numeric" maxLength={2} aria-label="Or type a jersey number" placeholder="or #"
                value={num} onChange={(ev) => setNum(ev.target.value.replace(/\D/g, ""))}
                onKeyDown={(ev) => { if (ev.key === "Enter" && typed && !busy) onConfirm(e, typed, play); }} />
            )}
            <button className="btn" disabled={busy || !chosen} onClick={() => onConfirm(e, chosen, play)}>Confirm{typed ? ` ${typed.label}` : ""}</button>
          </div>
          {zone}{assist}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {plays.length > 1 && (
              <select className="input w-auto text-xs" value={play} onChange={(ev) => setPlay(ev.target.value as Play)}>
                {plays.map((p) => <option key={p.play} value={p.play}>{p.label}</option>)}
              </select>
            )}
            <button className="btn-ghost" disabled={busy || e.clip_status !== "ready"} title="The basket happened before this clip starts" onClick={() => onEarlier(e)}><span className="group-data-[big]:lg:hidden">Basket is earlier: start</span><span className="hidden group-data-[big]:lg:inline">Start</span> 15 s sooner</button>
            <button className="btn-ghost" disabled={busy} onClick={() => onDelete(e)}>Not a basket</button>
          </div>
        </div>
      ) : <>{zone}{assist}</>}
      {!isCoach && assistText(e) && <p className="text-sm text-white/75">{assistText(e)}</p>}
    </div>
  );
}
