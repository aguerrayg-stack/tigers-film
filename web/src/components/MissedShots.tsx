"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import { scorerByNumber, scorersFrom, type Scorer } from "@/lib/scorers";
import type { ClipEvent, EngineJob, EventExtra, Game, OppPlayer, StatLine } from "@/lib/types";
import type { TagRow } from "@/lib/playTags";
import { tagLabels } from "@/lib/clipTags";
import { useTags } from "@/lib/useTags";
import ClipPlayer from "./ClipPlayer";
import ReboundPicker from "./ReboundPicker";
import { canRebound, countRebounds, reboundOf, reboundsFromTally, tallyDiffers, type Rebound } from "@/lib/rebounds";
import type { TallyEventRow } from "@/lib/tallyMatch";
import WatchAndTag from "./WatchAndTag";
import BasketStrip from "./BasketStrip";
import TagBar from "./TagBar";
import Watch, { canWatch } from "./Watch";

type Filter = "us" | "opp" | "all" | "oreb" | "check" | "ft" | "removed";
type Undo = { id: string; what: string; before: Partial<ClipEvent> };

const quarter = (e: ClipEvent) => (e.period ? (e.period > 4 ? "OT" : `Q${e.period}`) : "Q?");
const isFt = (e: ClipEvent) => e.type === "ft_missed";

/**
 * Missed shots the Mac found by watching the hoops in the film. The team comes with each one;
 * the coach can add who shot it, tag it, or throw out a clip that isn't a missed shot.
 */
export default function MissedShots({ game, events, stats, job, ourName, isCoach, oppRoster, tagRows, teamTags, makes, plays, hasMakes, view = "film", switcher }: {
  game: Game; events: ClipEvent[]; stats: StatLine[]; job: EngineJob | null; ourName: string; isCoach: boolean;
  oppRoster: OppPlayer[]; tagRows: TagRow[]; teamTags: string[]; /** Line the film up with the Tally's plays, to compare rebounds. */ makes: ClipEvent[]; plays: TallyEventRow[]; /** Misses are the shots that aren't made baskets, so those come first. */ hasMakes: boolean;
  /** The clips to watch and tag, or the button that finds them. */ view?: "film" | "setup"; switcher?: React.ReactNode;
}) {
  const router = useRouter();
  const scouting = game.kind === "scouting";
  const [filter, setFilter] = useState<Filter>(() => {
    const first = scouting ? "opp" : "us";
    return events.some((e) => e.side === first && !isFt(e) && !e.extra?.rejected) ? first : "all";
  });
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [watching, setWatching] = useState(false);
  const { tags, custom, toggle, error: tagError } = useTags(events, NO_PLAYS, tagRows, teamTags);
  const scorers = useMemo(() => scorersFrom(stats, game.opponent, oppRoster).filter((s) => s.jersey), [stats, game.opponent, oppRoster]);

  const tallyRebounds = useMemo(() => reboundsFromTally(makes, events, plays), [makes, events, plays]);

  const running = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [running, router]);

  const kept = events.filter((e) => !e.extra?.rejected);
  const lists: Record<Filter, ClipEvent[]> = {
    us: kept.filter((e) => e.side === "us" && !isFt(e)), opp: kept.filter((e) => e.side === "opp" && !isFt(e)),
    all: kept, oreb: kept.filter((e) => canRebound(e) && reboundOf(e)?.kind === "off"),
    check: kept.filter((e) => canRebound(e) && !e.extra?.rebound && tallyDiffers(reboundOf(e), tallyRebounds.get(e.id))), ft: kept.filter(isFt), removed: events.filter((e) => e.extra?.rejected),
  };

  async function findMisses() {
    setBusy(true); setMsg(null);
    const { error } = await createClient().from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "find_misses" });
    setBusy(false);
    if (error) setMsg(error.code === "23514" ? "Your database needs the newest update first: run 20261228000000_find_misses.sql in Supabase." : error.message);
    router.refresh();
  }

  if (view === "setup") {
    const tally = (side: "us" | "opp") => {
      const lines = stats.filter((s) => s.side === side && s.fga != null && s.fgm != null);
      const total = lines.filter((s) => s.is_team_total);
      return (total.length ? total : lines).reduce((n, s) => n + s.fga! - s.fgm!, 0);
    };
    const checks = (["us", "opp"] as const).filter((s) => tally(s) > 0 && lists[s].length > 0)
      .map((s) => `${s === "us" ? ourName : game.opponent}: ${lists[s].length} on film, ${tally(s)} in the Tally`);
    return (
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Missed shots {kept.length > 0 && <span className="muted">({kept.length})</span>}</h2>
        <p className="muted">
          {events.length ? <>The clips are on the <Link className="underline hover:text-white" href={`/games/${game.id}?tab=film&show=misses`}>Film tab</Link>, under Missed.</>
            : !hasMakes ? "Find the made baskets first. Missed shots are the shots the scoreboard didn't count."
            : "Your Mac watches both hoops and clips every shot that didn't go in. Then it reads who took each one, for you to check. It takes a bit longer than the film itself."}
        </p>
        {isCoach && hasMakes && (
          <button className={events.length ? "btn-ghost" : "btn"} disabled={busy || running || game.film_source !== "mac"} onClick={findMisses}>
            {events.length ? "Find again" : "Find missed shots"}
          </button>
        )}
        {running && (
          <p className="text-sm text-sky-300">
            {job?.status === "queued" ? "Waiting for your Mac to start."
              : `Your Mac is watching the film for shots… ${Math.round((job?.progress ?? 0) * 100)}%. Keep it plugged in with the lid open; you can keep working here.`}
          </p>
        )}
        {job && !running && job.message && (
          <p className={`text-xs ${job.status === "error" ? "text-amber-300" : "text-white/60"}`}>
            {/not built yet/.test(job.message) ? "The engine on your Mac needs the newest update before it can find missed shots." : job.message}
          </p>
        )}
        {checks.length > 0 && <p className="text-xs text-white/60">Missed shots by team. {checks.join(". ")}.</p>}
        {msg && <p role="status" className="text-sm text-amber-200">{msg}</p>}
      </section>
    );
  }

  const reb = countRebounds(events);
  const shown = lists[filter];
  const current = shown.find((e) => e.id === sel) ?? shown[0] ?? null;
  const at = current ? shown.indexOf(current) : -1;
  const next = at >= 0 && at < shown.length - 1 ? () => setSel(shown[at + 1].id) : undefined;
  const sideName = (e: ClipEvent) => (e.side === "us" ? ourName : e.side === "opp" ? game.opponent : "Team not known");
  const what = (e: ClipEvent) => (isFt(e) ? "missed free throw" : "missed shot");

  async function save(e: ClipEvent, change: Partial<ClipEvent>, label: string, move = false) {
    setBusy(true); setMsg(null);
    const after = move ? shown[at + 1]?.id ?? shown[at - 1]?.id ?? null : e.id;
    const { error } = await createClient().from("events").update(change).eq("id", e.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    const before = Object.fromEntries(Object.keys(change).map((k) => [k, e[k as keyof ClipEvent] ?? null])) as Partial<ClipEvent>;
    setUndo({ id: e.id, what: label, before });
    setSel(after);
    router.refresh();
  }
  const setShooter = (e: ClipEvent, s: Scorer | null) => {
    const { scorer_key: _k, scorer_label: _l, ...rest } = e.extra ?? {};
    void _k; void _l;
    const extra: EventExtra = s ? { ...rest, scorer_key: s.key, scorer_label: s.label } : rest;
    return save(e, { jersey_read: s?.jersey ?? null, title: s ? `${s.label} ${what(e)}` : null, confirmed_at: s ? new Date().toISOString() : null, extra }, s ? `shooter (${s.label})` : "shooter");
  };
  const setSide = (e: ClipEvent, side: "us" | "opp") => {
    const { scorer_key: _k, scorer_label: _l, rebound: _r, ...rest } = e.extra ?? {};
    void _k; void _l; void _r;
    return save(e, { side, jersey_read: null, title: null, confirmed_at: null, extra: rest }, "team change");
  };
  const setRebound = (e: ClipEvent, r: Rebound | null) => {
    const { rebound: _r, ...rest } = e.extra ?? {};
    void _r;
    return save(e, { extra: r ? { ...rest, rebound: r } : rest }, "rebound", filter === "check" || (filter === "oreb" && r?.kind !== "off"));
  };
  const reject = (e: ClipEvent) => save(e, { extra: { ...(e.extra ?? {}), rejected: true } }, "\"Not a miss\"", true);
  const putBack = (e: ClipEvent) => {
    const { rejected: _r, ...rest } = e.extra ?? {};
    void _r;
    return save(e, { extra: rest }, "\"Put back\"", true);
  };
  async function undoLast() {
    if (!undo) return;
    setBusy(true);
    const { error } = await createClient().from("events").update(undo.before).eq("id", undo.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    setSel(undo.id);
    setUndo(null);
    router.refresh();
  }

  const watchable = shown.filter(canWatch);
  if (watching && watchable.length) {
    const leave = (id: string | null) => { setWatching(false); if (id) setSel(id); };
    return (
      <Watch start={current?.id} onClose={leave} onEdit={isCoach ? leave : undefined}
        clips={watchable.map((e) => ({
          event: e, who: e.extra?.scorer_label || sideName(e), tags: tagLabels(e, tags.get(e.id) ?? []),
          detail: [quarter(e), e.game_clock, isFt(e) ? "missed FT" : "missed shot"].filter(Boolean).join(", "),
        }))} />
    );
  }

  const filters: [Filter, string][] = [
    ...(scouting ? [["opp", game.opponent], ["us", ourName]] : [["us", ourName], ["opp", game.opponent]]) as [Filter, string][],
    ["all", "All"],
    ...(lists.oreb.length ? [["oreb", "Off. rebounds"]] as [Filter, string][] : []),
    ...(isCoach && (lists.check.length || filter === "check") ? [["check", "Check rebound"]] as [Filter, string][] : []),
    ...(lists.ft.length ? [["ft", "Free throws"]] as [Filter, string][] : []),
    ...(lists.removed.length ? [["removed", "Not misses"]] as [Filter, string][] : []),
  ];
  const undoButton = isCoach && undo && <button className="btn-ghost" disabled={busy} onClick={undoLast}>↶ Undo {undo.what}</button>;
  const message = msg && <p role="status" className="text-sm text-amber-200">{msg}</p>;

  return (
    <section className="space-y-2" aria-label="Missed shots">
      <WatchAndTag film={<ClipPlayer event={current} film={game} autoPlay={!!sel} bare />}
        position={at >= 0 ? `${at + 1} of ${shown.length}` : ""} onPrev={at > 0 ? () => setSel(shown[at - 1].id) : undefined} onNext={next}
        strip={<BasketStrip baskets={shown} current={current?.id ?? null} tagged={new Set([...tags].filter(([, t]) => t.length).map(([id]) => id))} onPick={setSel} />}
        below={
          <div className="flex flex-wrap items-center gap-2">
            {watchable.length > 0 && <button type="button" className="btn" onClick={() => setWatching(true)}>Watch full screen</button>}
            {undoButton}{message}
          </div>
        }
        top={<>
        {switcher}
        <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Which missed shots">
          {filters.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setSel(null); }} className={`seg ${filter === f ? "seg-on" : ""}`}>
              {label} <span className="tabular-nums opacity-70">{lists[f].length}</span>
            </button>
          ))}
        </div>
        {reb.open < lists.all.filter(canRebound).length && (
          <p className="text-xs text-white/60">
            Rebounds off these misses. {(scouting ? ["opp", "us"] as const : ["us", "opp"] as const).map((s) => `${s === "us" ? ourName : game.opponent}: ${reb[s].off} offensive, ${reb[s].def} defensive`).join(". ")}.
            {reb.open > 0 && ` ${reb.open} not marked.`}
          </p>
        )}
        </>}>
        {current ? (
          <div className="flex flex-col gap-3 rounded-xl bg-panel p-3.5 group-data-[big]:gap-4 group-data-[big]:bg-transparent group-data-[big]:p-0">
            <div className="space-y-3 group-data-[big]:order-last group-data-[big]:rounded-lg group-data-[big]:border group-data-[big]:border-line group-data-[big]:p-3">
            <div>
              <p className="text-[13px] text-white/60">
                Miss {at + 1} of {shown.length} · {quarter(current)}{current.game_clock && ` ${current.game_clock}`} · film {fmtTime(current.t_event_s ?? current.t_start_s)}
              </p>
              <p className="text-xl font-bold tracking-tight">{current.extra?.scorer_label ?? sideName(current)}, {what(current)}</p>
            </div>
            {current.extra?.fouled && !current.extra.rejected && (
              <p className="text-xs text-amber-300">Free throws came right after, so there was probably a foul on this shot. If so, it isn&apos;t a missed shot in the box score.</p>
            )}
            {isCoach && (current.extra?.rejected
              ? <button className="btn-ghost" disabled={busy} onClick={() => putBack(current)}>Put back</button>
              : <Shooter key={`${current.id}:${current.side}`} e={current} scorers={scorers} busy={busy} onPick={setShooter} onSide={setSide} onReject={reject} names={{ us: ourName, opp: game.opponent }} />)}
            {isCoach && !isFt(current) && !current.extra?.rejected && (
              <ReboundPicker key={`rebound:${current.id}`} e={current} scorers={scorers} names={{ us: ourName, opp: game.opponent }} tally={tallyRebounds.get(current.id)} busy={busy} onPick={setRebound} />
            )}
            </div>
            {!current.extra?.rejected && (
              <TagBar event={current} tags={tags.get(current.id) ?? []} custom={custom} isCoach={isCoach} onToggle={(t) => { setSel(current.id); void toggle(current.id, t); }} onNext={next} />
            )}
            {tagError && <p role="alert" className="text-sm text-amber-200">{tagError}</p>}
          </div>
        ) : <p className="rounded-xl bg-panel p-3.5 font-semibold">No missed shots here.</p>}
        <div className="hidden space-y-2 group-data-[big]:block">{undoButton}{message}</div>
      </WatchAndTag>
    </section>
  );
}

const NO_PLAYS: never[] = [];

/** Who shot it, plus the ways a clip can be wrong. */
function Shooter({ e, scorers, busy, names, onPick, onSide, onReject }: {
  e: ClipEvent; scorers: Scorer[]; busy: boolean; names: Record<"us" | "opp", string>;
  onPick: (e: ClipEvent, s: Scorer | null) => void; onSide: (e: ClipEvent, side: "us" | "opp") => void; onReject: (e: ClipEvent) => void;
}) {
  const side = scorers.filter((s) => s.side === e.side);
  const [num, setNum] = useState("");
  const typed = /^\d{1,2}$/.test(num) && e.side ? side.find((s) => s.jersey === num) ?? scorerByNumber(e.side, num) : null;
  const picked = e.extra?.scorer_key ?? "";
  const options = picked && !side.some((s) => s.key === picked) && e.side && e.jersey_read ? [...side, scorerByNumber(e.side, e.jersey_read)] : side;
  const chosen = options.find((s) => s.key === picked || (picked && s.jersey === e.jersey_read))?.key ?? "";
  const other = e.side === "us" ? "opp" : "us";
  // The Mac's guess from the jersey, until a shooter is picked
  const read = !picked && e.side ? e.extra?.film_jersey : undefined;
  const guess = read && e.side ? side.find((s) => s.jersey === read) ?? scorerByNumber(e.side, read) : null;
  return (
    <div className="space-y-2">
      {guess && (
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn" disabled={busy} onClick={() => onPick(e, guess)}>Yes, {guess.label}</button>
          <span className="text-xs text-white/60">Best guess from the film. Check the clip.</span>
        </div>
      )}
      {e.side && (
        <div className="flex gap-2 group-data-[big]:lg:flex-wrap">
          {options.length > 0 && (
            <select className="input group-data-[big]:lg:basis-full" aria-label="Who shot it" disabled={busy} value={chosen} onChange={(ev) => onPick(e, options.find((s) => s.key === ev.target.value) ?? null)}>
              <option value="">Who shot it?</option>
              {options.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          )}
          <form className="flex shrink-0 gap-2" onSubmit={(ev) => { ev.preventDefault(); if (typed) onPick(e, typed); }}>
            <input className="input w-16 font-mono" inputMode="numeric" maxLength={2} aria-label="Shooter's jersey number" placeholder={options.length ? "or #" : "#"}
              value={num} onChange={(ev) => setNum(ev.target.value.replace(/\D/g, ""))} />
            {(typed || !options.length) && <button className="btn" disabled={busy || !typed}>Save</button>}
          </form>
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-xs">
        {e.side ? <button className="btn-ghost" disabled={busy} onClick={() => onSide(e, other)}>{names[other]} shot it</button>
          : (["us", "opp"] as const).map((s) => <button key={s} className="btn-ghost" disabled={busy} onClick={() => onSide(e, s)}>{names[s]} shot it</button>)}
        <button className="btn-ghost" disabled={busy} onClick={() => onReject(e)}>Not a missed shot</button>
      </div>
    </div>
  );
}
