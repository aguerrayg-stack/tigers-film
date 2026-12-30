"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { scorerKey } from "@/lib/scorers";
import { fmtTime } from "@/lib/season";
import { filmZoneShots, fromFilmOnly, zoneCoverage } from "@/lib/filmZones";
import { FINE_LABEL, filmShots, teamZones, zoneOf, zonesOfLine, zonesOfShots, type FilmShot, type LocShot } from "@/lib/shots";
import type { ClipEvent, Game, StatLine } from "@/lib/types";
import ShotChart, { SpotBars } from "./ShotChart";
import ClipPlayer from "./ClipPlayer";

type Who = { key: string; side: "us" | "opp"; label: string; line?: StatLine; jersey?: string | null };

/**
 * One game's shot charts: each team and each player, from the Tally's zone numbers and
 * the made baskets confirmed on film. The coach can watch a make and tap where it was shot.
 */
export default function GameShots({ game, stats, events, located = [], hudl = [], ourName, isCoach }: {
  game: Game; stats: StatLine[]; events: ClipEvent[]; located?: LocShot[]; ourName: string; isCoach: boolean;
  /** Hudl's shot chart zones, one row per attempt at its zone (no real spot). */
  hudl?: LocShot[];
}) {
  const router = useRouter();
  const [who, setWho] = useState(game.kind === "scouting" ? "team:opp" : "team:us");
  const [source, setSource] = useState<"tally" | "hudl">("tally");
  const [sel, setSel] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const shots = useMemo(() => filmShots(events.filter((e) => e.type !== "missed_fg")), [events]);
  const people: Who[] = useMemo(() => {
    const list: Who[] = [{ key: "team:us", side: "us", label: ourName }, { key: "team:opp", side: "opp", label: game.opponent }];
    for (const l of stats) {
      if (l.is_team_total || !l.jersey_number || !(l.fga ?? 0)) continue;
      list.push({ key: scorerKey(l), side: l.side, label: `#${l.jersey_number} ${l.name ?? ""}`.trim(), line: l, jersey: l.jersey_number });
    }
    // Players who only show up in the located shots (no box score line for them).
    for (const s of [...located, ...hudl, ...filmZoneShots(events, "us"), ...filmZoneShots(events, "opp")]) {
      if (!s.jersey || list.some((p) => p.side === s.side && p.jersey === s.jersey)) continue;
      list.push({ key: `${s.side}:${s.jersey}:${(s.player_name ?? "").toLowerCase()}`, side: s.side, label: `#${s.jersey} ${s.player_name ?? ""}`.trim(), jersey: s.jersey });
    }
    const num = (p: Who) => (p.key.startsWith("team:") ? -1 : Number(p.jersey) || 0);
    return list.sort((a, b) => num(a) - num(b));
  }, [stats, located, hudl, events, ourName, game.opponent]);
  const current = people.find((p) => p.key === who) ?? people[0];

  const isTeam = current.key.startsWith("team:");
  const sideLines = stats.filter((l) => l.side === current.side);
  const sideTally = located.some((s) => s.side === current.side);
  const sideHudl = hudl.some((s) => s.side === current.side);
  // Tiger Tally spots unless the coach picks Hudl, or this side only has Hudl.
  const useHudl = sideHudl && (source === "hudl" || !sideTally);
  const pick = (list: LocShot[]) => list.filter((s) => s.side === current.side && (isTeam || s.jersey === current.jersey));
  const hudlSpots = useHudl ? pick(hudl) : [];
  const spots = useHudl ? [] : pick(located);
  // Nothing placed for this team: use the zones the coach picked on the film.
  const fromFilm = !sideTally && !sideHudl ? pick(filmZoneShots(events, current.side)) : [];
  const cover = zoneCoverage(events, current.side);
  const byFilm = fromFilm.length > 0, makesOnly = byFilm && !cover.percentOk;
  const counted = useHudl ? hudlSpots : byFilm ? fromFilm.filter((s) => !makesOnly || s.made) : spots;
  const { zones, unknown2a } = useHudl || byFilm || spots.length
    ? { zones: zonesOfShots(counted), unknown2a: 0 }
    : !current.line && !isTeam
    ? { zones: zonesOfShots([]), unknown2a: 0 }
    : isTeam
    ? teamZones(sideLines)
    : (() => { const z = zonesOfLine(current.line!); return { zones: z, unknown2a: z.known ? 0 : Math.max(0, (current.line!.fga ?? 0) - (current.line!.fg3a ?? 0) - z.rim.a - z.mid.a) }; })();
  const mine = shots.filter((s) => (isTeam ? s.side === current.side : s.scorer_key === current.key));
  const tallyMakes = zones.rim.m + zones.mid.m + zones.three.m;
  const selected = mine.find((s) => s.id === sel) ?? null;
  const selectedEvent = events.find((e) => e.id === selected?.id) ?? null;

  async function place(x: number, y: number) {
    if (!selected) return;
    setBusy(true); setMsg(null);
    const ev = events.find((e) => e.id === selected.id);
    const fine = zoneOf(x, y);
    const threeOnCourt = fine.endsWith("3");
    if (threeOnCourt !== (selected.points === 3)) {
      setMsg(`That spot is ${threeOnCourt ? "behind" : "inside"} the 3-point line but this basket was a ${selected.points}. Saved anyway; check it.`);
    }
    const { error } = await createClient().from("events").update({
      shot_x: x, shot_y: y, zone: fine, extra: { ...(ev?.extra ?? {}), shot_zone: undefined, shot_spot_by: "coach" },
    }).eq("id", selected.id);
    setBusy(false);
    if (error) return setMsg(error.message);
    setPlacing(false);
    // Move on to the next make that has no spot yet.
    const next = mine.find((s) => s.id !== selected.id && s.x == null);
    setSel(next?.id ?? selected.id);
    router.refresh();
  }

  async function clearSpot(s: FilmShot) {
    setBusy(true);
    const ev = events.find((e) => e.id === s.id);
    const { error } = await createClient().from("events").update({ shot_x: null, shot_y: null, zone: null, extra: { ...(ev?.extra ?? {}), shot_zone: undefined, shot_spot_by: "none" } }).eq("id", s.id);
    setBusy(false);
    if (error) setMsg(error.message);
    router.refresh();
  }

  const chip = (p: Who) => (
    <button key={p.key} onClick={() => { setWho(p.key); setSel(null); setPlacing(false); }}
      className={`rounded-full border px-3 py-1 text-xs ${p.key === current.key ? "border-accent bg-accent text-black" : "border-line hover:bg-white/5"}`}>
      {p.label}
    </button>
  );

  if (!stats.length && !located.length && !hudl.length && !events.length) {
    return <section className="card"><p className="muted">No shots yet. Add a Tiger Tally file on the Setup tab, or find the made baskets on film and pick a zone for each one.</p></section>;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">{people.filter((p) => p.side === "us").map(chip)}</div>
        <div className="flex flex-wrap gap-2">{people.filter((p) => p.side === "opp").map(chip)}</div>
      </div>

      {sideTally && sideHudl && (
        <div className="flex items-center gap-2 text-sm" role="group" aria-label="Shot chart source">
          <span className="text-white/60">Chart from</span>
          {(["tally", "hudl"] as const).map((k) => (
            <button key={k} onClick={() => setSource(k)} aria-pressed={source === k}
              className={`rounded-md border px-3 py-1 ${source === k ? "border-accent bg-accent text-black" : "border-line hover:bg-white/5"}`}>
              {k === "tally" ? "Tiger Tally (every shot placed)" : "Hudl (shot zones)"}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4">
          <ShotChart title={current.label} zones={zones} unknown2a={unknown2a} shots={mine} attempts={spots} zoneShots={counted} makesOnly={makesOnly}
            placing={placing} onPlace={place} selected={sel} onSelect={(id) => setSel(id || null)} />
          {!makesOnly && <div className="rounded-2xl bg-panel p-4"><SpotBars zones={zones} shots={counted} /></div>}
        </section>

        <section className="card space-y-3">
          {useHudl && (
            <p className="text-sm text-white/70">
              From Hudl&apos;s shot chart: {hudlSpots.length} shots, {hudlSpots.filter((s) => s.made).length} made, counted by Hudl&apos;s zones.
              Hudl tags the zone, not the exact spot, so there are no dots.{sideTally ? " Switch to Tiger Tally to see every shot placed." : ""}
            </p>
          )}
          {spots.length > 0 && (
            <p className="text-sm text-white/70">
              {spots.length} shots placed in the Tiger Tally app, {spots.filter((s) => s.made).length} made. Every shot shows them one by one.
            </p>
          )}
          <div>
            <h2 className="font-semibold">Made baskets on film</h2>
            <p className="muted">
              {sideTally || sideHudl || stats.some((l) => l.side === current.side) ? <>
              {mine.length} of {tallyMakes} made field goals in the Tally are confirmed on film
              {mine.length ? `, ${mine.filter((s) => s.fine).length} with a zone` : ""}.
              {mine.length < tallyMakes && " Confirm more on the Film tab."}
              </> : <>
              {cover.makesPlaced} of {current.side === "us" ? ourName : game.opponent}&apos;s {cover.makes} made baskets have a zone{cover.misses > 0 && `, and ${cover.missesPlaced} of ${cover.misses} misses`}. Pick zones on the Film tab while you tag.
              {byFilm && fromFilmOnly(events, current.side) > 0 && ` ${fromFilmOnly(events, current.side)} of them were read from the film, so a few may be off.`}
              {makesOnly && " Shooting percentages show once the misses have zones too."}
              </>}
            </p>
          </div>
          {selectedEvent && <ClipPlayer event={selectedEvent} film={game} autoPlay />}
          {isCoach && selected && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {placing
                ? <><span className="text-accent">Tap the court where {selected.label} shot it.</span>
                    <button className="btn-ghost" onClick={() => setPlacing(false)}>Cancel</button></>
                : <><button className="btn" disabled={busy} onClick={() => setPlacing(true)}>{selected.x == null ? "Place on court" : "Move spot"}</button>
                    {selected.x != null && <button className="btn-ghost" disabled={busy} onClick={() => clearSpot(selected)}>Clear spot</button>}</>}
            </div>
          )}
          {msg && <p className="text-sm text-amber-200">{msg}</p>}
          <ul className="max-h-96 divide-y divide-line overflow-auto text-sm">
            {mine.map((s) => (
              <li key={s.id}>
                <button onClick={() => { setSel(s.id); setPlacing(false); }}
                  className={`flex w-full items-center gap-3 px-1 py-1.5 text-left hover:bg-white/5 ${s.id === sel ? "bg-white/10" : ""}`}>
                  <span className="w-28 whitespace-nowrap font-mono text-white/60" title="Time in the film">{s.period ? `Q${s.period} · ` : ""}{fmtTime(s.t)}</span>
                  <span className="flex-1">{s.label}</span>
                  <span className="font-mono">+{s.points}</span>
                  <span className={`w-20 text-right text-xs ${s.fine ? "text-accent" : "text-white/50"}`}>{s.fine ? FINE_LABEL[s.fine] : "no zone"}</span>
                </button>
              </li>
            ))}
            {!mine.length && <li className="py-2 muted">No confirmed made baskets for {current.label} yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
