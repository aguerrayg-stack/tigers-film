import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { seasonFor } from "@/lib/season";
import { byGame, loadSeason } from "@/lib/seasonShots";
import { ZONES, addZones, emptyZones, filmShots, fmtPct, teamZones, zonesOfLine, type ZoneTotals } from "@/lib/shots";
import ShotChart from "@/components/ShotChart";

const ma = (z: { m: number; a: number }) => `${z.m}-${z.a}`;

export default async function SeasonShots({ searchParams }: PageProps<"/shots">) {
  const { supabase, team } = await getSession();
  if (!team) notFound();
  const sp = await searchParams;
  await io(); // the default season depends on today's date
  const season = typeof sp.season === "string" ? sp.season : seasonFor(new Date());
  const { seasons, lines, events } = await loadSeason(supabase, team.id, season);
  const games = byGame(lines);
  const ourName = team.short_name || team.name;

  const us = emptyZones(), opp = emptyZones();
  let usUnknown = 0, oppUnknown = 0;
  const perGame = games.map(({ game, lines: gl }) => ({
    game, u: teamZones(gl.filter((l) => l.side === "us")), o: teamZones(gl.filter((l) => l.side === "opp")),
  }));
  for (const { u, o } of perGame) {
    addZones(us, u.zones); addZones(opp, o.zones);
    usUnknown += u.unknown2a; oppUnknown += o.unknown2a;
  }

  // Our players across the season, by jersey number.
  const players = new Map<string, { jersey: string; name: string; games: Set<string>; zones: ZoneTotals; pts: number }>();
  for (const l of lines) {
    if (l.side !== "us" || l.is_team_total || !l.jersey_number) continue;
    const p = players.get(l.jersey_number) ?? { jersey: l.jersey_number, name: l.name ?? "", games: new Set(), zones: emptyZones(), pts: 0 };
    p.games.add(l.game_id); addZones(p.zones, zonesOfLine(l)); p.pts += l.pts ?? 0;
    players.set(l.jersey_number, p);
  }
  const roster = [...players.values()].filter((p) => ZONES.some((z) => p.zones[z].a)).sort((a, b) => b.pts - a.pts);
  const shots = filmShots(events);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Season shot charts</h1>
        <form className="ml-auto flex items-center gap-2 text-sm">
          <select name="season" defaultValue={season} className="input w-auto py-1">
            {[...new Set([season, ...seasons])].map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="btn-ghost py-1">Show</button>
        </form>
      </div>
      {!games.length && <p className="card muted">No Tiger Tally files imported for {season} yet. Import them on each game, or several at once on the Import page.</p>}

      {games.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card">
              <ShotChart title={`${ourName} · ${games.length} game${games.length > 1 ? "s" : ""}`} zones={us} unknown2a={usUnknown}
                shots={shots.filter((s) => s.side === "us")} />
            </section>
            <section className="card">
              <ShotChart title="Opponents against us" zones={opp} unknown2a={oppUnknown} shots={shots.filter((s) => s.side === "opp")} />
            </section>
          </div>

          <section className="card overflow-x-auto">
            <h2 className="mb-2 font-semibold">Players</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-white/60">
                <tr><th className="py-1">#</th><th>Player</th><th className="text-right">GP</th><th className="text-right">PTS</th>
                  <th className="text-right">Rim</th><th className="text-right">Mid</th><th className="text-right">3PT</th><th className="text-right">Rim share</th></tr>
              </thead>
              <tbody className="font-mono">
                {roster.map((p) => {
                  const att = ZONES.reduce((s, z) => s + p.zones[z].a, 0);
                  return (
                    <tr key={p.jersey} className="border-t border-line">
                      <td className="py-1">{p.jersey}</td>
                      <td className="font-sans"><Link className="hover:text-accent" href={`/shots/players/${encodeURIComponent(p.jersey)}?season=${season}`}>{p.name}</Link></td>
                      <td className="text-right">{p.games.size}</td><td className="text-right">{p.pts}</td>
                      {ZONES.map((z) => <td key={z} className="text-right">{ma(p.zones[z])} <span className="text-white/50">{fmtPct(p.zones[z])}</span></td>)}
                      <td className="text-right">{att ? `${Math.round((p.zones.rim.a / att) * 100)}%` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="card overflow-x-auto">
            <h2 className="mb-2 font-semibold">Game by game</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-white/60">
                <tr><th className="py-1">Date</th><th>Opponent</th>
                  {ZONES.map((z) => <th key={z} className="text-right">Us {z === "three" ? "3PT" : z === "rim" ? "rim" : "mid"}</th>)}
                  {ZONES.map((z) => <th key={`o${z}`} className="text-right">Them {z === "three" ? "3PT" : z === "rim" ? "rim" : "mid"}</th>)}</tr>
              </thead>
              <tbody className="font-mono">
                {perGame.map(({ game, u: { zones: u }, o: { zones: o } }) => (
                  <tr key={game.id} className="border-t border-line">
                    <td className="py-1">{game.game_date}</td>
                    <td className="font-sans"><Link className="hover:text-accent" href={`/games/${game.id}/shots`}>{game.location === "away" ? "@ " : "vs "}{game.opponent}</Link></td>
                    {ZONES.map((z) => <td key={z} className="text-right">{ma(u[z])}</td>)}
                    {ZONES.map((z) => <td key={`o${z}`} className="text-right">{ma(o[z])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
