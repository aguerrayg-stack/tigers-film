import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { rosterNames } from "@/lib/baskets";
import { getSession } from "@/lib/supabase/server";
import { fmtDate, seasonFor } from "@/lib/season";
import { loadSeason, seasonGames } from "@/lib/seasonShots";
import { ZONES, addZones, emptyZones, filmShots, fmtPct, teamZones, zonesOfLine, zonesOfShots, type ZoneTotals } from "@/lib/shots";
import { TeamTabs } from "@/components/ScoutTabs";
import SeasonChart from "@/components/SeasonChart";

export const metadata = { title: "Shot charts" };

const ma = (z: { m: number; a: number }) => `${z.m}-${z.a}`;
const SHORT = { rim: "Rim", mid: "Mid", three: "3PT" } as const;

export default async function SeasonShots({ searchParams }: PageProps<"/shots">) {
  const { supabase, team } = await getSession();
  if (!team) notFound();
  const sp = await searchParams;
  await io(); // the default season depends on today's date
  const season = typeof sp.season === "string" ? sp.season : seasonFor(new Date());
  const [{ seasons, lines, events, located, hudl }, names] = await Promise.all([loadSeason(supabase, team.id, season), rosterNames(supabase, team.id, season)]);
  const games = seasonGames(lines, located, hudl);
  const ourName = team.short_name || team.name;

  const us = emptyZones(), opp = emptyZones();
  let usUnknown = 0, oppUnknown = 0;
  // A side with located shots is counted from them (every attempt has a spot), then from Hudl's
  // zones, otherwise from the box score.
  const sideZones = (gl: typeof lines, gs: typeof located, gh: typeof hudl, side: "us" | "opp") => {
    const spots = gs.filter((s) => s.side === side);
    if (spots.length) return { zones: zonesOfShots(spots), unknown2a: 0, located: true, hudl: false };
    const hz = gh.filter((s) => s.side === side);
    if (hz.length) return { zones: zonesOfShots(hz), unknown2a: 0, located: false, hudl: true };
    return { ...teamZones(gl.filter((l) => l.side === side)), located: false, hudl: false };
  };
  const perGame = games.map(({ game, lines: gl, shots: gs, hudl: gh }) => ({
    game, u: sideZones(gl, gs, gh, "us"), o: sideZones(gl, gs, gh, "opp"),
  }));
  for (const { u, o } of perGame) {
    addZones(us, u.zones); addZones(opp, o.zones);
    usUnknown += u.unknown2a; oppUnknown += o.unknown2a;
  }

  // Our players across the season, by jersey number.
  const players = new Map<string, { jersey: string; name: string; games: Set<string>; zones: ZoneTotals; pts: number }>();
  const playerOf = (jersey: string, name: string) => {
    const p = players.get(jersey) ?? { jersey, name, games: new Set<string>(), zones: emptyZones(), pts: 0 };
    if (!p.name && name) p.name = name;
    players.set(jersey, p);
    return p;
  };
  for (const { game, lines: gl, shots: gs, hudl: gh } of games) {
    // Placed spots when the game has them, else Hudl's zones for the players Hudl tagged.
    const placedSpots = gs.filter((s) => s.side === "us");
    const ourSpots = placedSpots.length ? placedSpots : gh.filter((s) => s.side === "us");
    for (const l of gl) {
      if (l.side !== "us" || l.is_team_total || !l.jersey_number) continue;
      const p = playerOf(l.jersey_number, l.name ?? "");
      p.games.add(game.id); p.pts += l.pts ?? 0;
      if (!ourSpots.length) addZones(p.zones, zonesOfLine(l));
    }
    for (const jersey of new Set(ourSpots.map((s) => s.jersey).filter((j): j is string => !!j))) {
      const mine = ourSpots.filter((s) => s.jersey === jersey);
      const p = playerOf(jersey, mine[0].player_name ?? "");
      p.games.add(game.id); addZones(p.zones, zonesOfShots(mine));
    }
  }
  const roster = [...players.values()].filter((p) => ZONES.some((z) => p.zones[z].a)).sort((a, b) => b.pts - a.pts);
  const shots = filmShots(events);
  const locatedGames = perGame.filter((g) => g.u.located).length;
  const hudlGames = perGame.filter((g) => g.u.hudl || g.o.hudl).length;

  // Attempts counted by spot: the ones placed on the court, plus Hudl's zones for games without them.
  const bySpot = (side: "us" | "opp") => {
    const from = new Set(perGame.filter((g) => (side === "us" ? g.u : g.o).hudl).map((g) => g.game.id));
    return [...located.filter((s) => s.side === side), ...hudl.filter((s) => s.side === side && from.has(s.game_id))];
  };
  const side = (label: string, k: "us" | "opp") => ({
    label, zones: k === "us" ? us : opp, unknown2a: k === "us" ? usUnknown : oppUnknown,
    attempts: located.filter((s) => s.side === k), zoneShots: bySpot(k), shots: shots.filter((s) => s.side === k),
  });
  const allSeasons = [...new Set([season, ...seasons])];

  return (
    <div data-wide className="space-y-4 pt-4">
      <TeamTabs at="shots" />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Shot charts</h1>
        <span className="muted">{season}, {games.length} game{games.length === 1 ? "" : "s"}</span>
        {allSeasons.length > 1 && (
          <form className="ml-auto flex items-center gap-2 text-sm">
            <select name="season" aria-label="Season" defaultValue={season} className="input w-auto py-1">
              {allSeasons.map((s) => <option key={s}>{s}</option>)}
            </select>
            <button className="btn-ghost py-1">Show</button>
          </form>
        )}
      </div>
      {!games.length ? <p className="rounded-2xl bg-panel p-4 muted">No stats for {season} yet. Add a Tiger Tally file on a game&apos;s Setup tab, or <Link href="/import" className="text-accent hover:underline">import several at once</Link>.</p> : (
        <>
          <SeasonChart sides={[side(ourName, "us"), side("Opponents", "opp")]}>
            <section className="overflow-x-auto rounded-2xl bg-panel p-4">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-xs text-white/60">
                  <tr><th className="pb-1.5 text-left text-base font-bold text-white">Our players</th>{ZONES.map((z) => <th key={z} className="pb-1.5 pl-3 text-right font-normal">{SHORT[z]}</th>)}</tr>
                </thead>
                <tbody>
                  {roster.map((p) => (
                    <tr key={p.jersey} className="border-t border-line hover:bg-white/[0.03]">
                      <td className="py-1.5"><Link className="font-semibold hover:text-accent" href={`/shots/players/${encodeURIComponent(p.jersey)}?season=${season}`}><span className="inline-block w-9 text-accent">#{p.jersey}</span>{names.get(p.jersey) ?? p.name}</Link></td>
                      {ZONES.map((z) => <td key={z} className="pl-3 text-right whitespace-nowrap">{ma(p.zones[z])} <span className="inline-block w-9 text-white/55">{fmtPct(p.zones[z])}</span></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </SeasonChart>

          <details>
            <summary className="cursor-pointer text-white/60 hover:text-white">Game by game</summary>
            <div className="mt-3 overflow-x-auto rounded-2xl bg-panel p-4">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-xs text-white/60">
                  <tr><th className="pb-1.5">Date</th><th>Opponent</th>
                    {ZONES.map((z) => <th key={z} className="pl-3 text-right">Us {SHORT[z].toLowerCase()}</th>)}
                    {ZONES.map((z) => <th key={`o${z}`} className="pl-3 text-right">Them {SHORT[z].toLowerCase()}</th>)}</tr>
                </thead>
                <tbody>
                  {perGame.map(({ game, u: { zones: u }, o: { zones: o } }) => (
                    <tr key={game.id} className="border-t border-line">
                      <td className="py-1.5 pr-3 whitespace-nowrap text-white/60">{fmtDate(game.game_date)}</td>
                      <td className="whitespace-nowrap"><Link className="font-semibold hover:text-accent" href={`/games/${game.id}?tab=shots`}>{game.location === "away" ? "at " : "vs "}{game.opponent}</Link></td>
                      {ZONES.map((z) => <td key={z} className="pl-3 text-right">{ma(u[z])}</td>)}
                      {ZONES.map((z) => <td key={`o${z}`} className="pl-3 text-right">{ma(o[z])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className="text-xs text-white/50">Shots come from the Tiger Tally app in {locatedGames} of {games.length} games{hudlGames ? `, Hudl's zones in ${hudlGames}` : ""}, and the box score in the rest.</p>
        </>
      )}
    </div>
  );
}
