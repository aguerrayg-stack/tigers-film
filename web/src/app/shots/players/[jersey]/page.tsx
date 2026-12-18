import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { fmtTime, seasonFor } from "@/lib/season";
import { loadSeason } from "@/lib/seasonShots";
import { ZONES, addZones, emptyZones, filmShots, fmtPct, zonesOfLine, zonesOfShots } from "@/lib/shots";
import ShotChart from "@/components/ShotChart";

export default async function PlayerShots({ params, searchParams }: PageProps<"/shots/players/[jersey]">) {
  const { jersey: raw } = await params;
  const jersey = decodeURIComponent(raw);
  const { supabase, team } = await getSession();
  if (!team) notFound();
  const sp = await searchParams;
  await io(); // the default season depends on today's date
  const season = typeof sp.season === "string" ? sp.season : seasonFor(new Date());
  const { lines, events, located, hudl } = await loadSeason(supabase, team.id, season);
  const mine = lines.filter((l) => l.side === "us" && !l.is_team_total && l.jersey_number === jersey);
  const placed = located.filter((s) => s.side === "us" && s.jersey === jersey);
  // Hudl's zones count only for games with no placed spots for our side.
  const placedGames = new Set(located.filter((s) => s.side === "us").map((s) => s.game_id));
  const hudlMine = hudl.filter((s) => s.side === "us" && s.jersey === jersey && !placedGames.has(s.game_id));
  const spots = [...placed, ...hudlMine];
  if (!mine.length && !spots.length) notFound();
  const name = mine[0]?.name || spots[0]?.player_name || "";
  // Games where we have every shot's spot (or Hudl zones) count from them; the others from the box score.
  const spotGames = new Set([...placedGames, ...hudl.filter((s) => s.side === "us").map((s) => s.game_id)]);
  const hudlGames = new Set(hudlMine.map((s) => s.game_id));

  const total = emptyZones();
  let unknown2a = 0;
  type Row = { id: string; game_id: string; games: (typeof located)[number]["games"]; pts: number | null; z: ReturnType<typeof emptyZones>; spots: boolean; hudl?: boolean };
  const rows: Row[] = [];
  for (const l of mine) {
    if (spotGames.has(l.game_id)) {
      rows.push({ id: l.id, game_id: l.game_id, games: l.games, pts: l.pts, z: zonesOfShots(spots.filter((s) => s.game_id === l.game_id)), spots: !hudlGames.has(l.game_id), hudl: hudlGames.has(l.game_id) });
      continue;
    }
    const z = zonesOfLine(l);
    if (!z.known) unknown2a += Math.max(0, (l.fga ?? 0) - (l.fg3a ?? 0) - z.rim.a - z.mid.a);
    rows.push({ id: l.id, game_id: l.game_id, games: l.games, pts: l.pts, z, spots: false });
  }
  for (const gid of new Set(spots.map((s) => s.game_id))) {
    if (rows.some((r) => r.game_id === gid)) continue;
    const gs = spots.filter((s) => s.game_id === gid);
    rows.push({ id: gid, game_id: gid, games: gs[0].games, pts: null, z: zonesOfShots(gs), spots: !hudlGames.has(gid), hudl: hudlGames.has(gid) });
  }
  rows.sort((a, b) => b.games.game_date.localeCompare(a.games.game_date));
  for (const r of rows) addZones(total, r.z);
  const shots = filmShots(events.filter((e) => e.side === "us" && e.extra?.scorer_key?.startsWith(`us:${jersey}:`)));
  const gameOf = new Map(events.map((e) => [e.id, e.games]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href={`/shots?season=${season}`} className="muted hover:text-white">← Season</Link>
        <h1 className="text-2xl font-bold">#{jersey} {name}</h1>
        <span className="muted">{season} · {rows.length} game{rows.length > 1 ? "s" : ""}{mine.length ? ` · ${mine.reduce((s, l) => s + (l.pts ?? 0), 0)} pts` : ""}{placed.length ? ` · ${placed.length} shots placed on the court` : ""}{hudlGames.size ? ` · ${hudlGames.size} game${hudlGames.size > 1 ? "s" : ""} from Hudl zones` : ""}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card"><ShotChart title={`#${jersey} ${name} · season`} zones={total} unknown2a={unknown2a} shots={shots} attempts={placed} zoneShots={spots} /></section>
        <div className="space-y-4">
          <section className="card overflow-x-auto">
            <h2 className="mb-2 font-semibold">Game by game</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-white/60">
                <tr><th className="py-1">Date</th><th>Opponent</th><th className="text-right">PTS</th>
                  <th className="text-right">Rim</th><th className="text-right">Mid</th><th className="text-right">3PT</th></tr>
              </thead>
              <tbody className="font-mono">
                {rows.map(({ id, game_id, games: g, pts, z, spots: located, hudl: fromHudl }) => (
                  <tr key={id} className="border-t border-line">
                    <td className="py-1">{g.game_date}</td>
                    <td className="font-sans"><Link className="hover:text-accent" href={`/games/${game_id}/shots`}>{g.location === "away" ? "@ " : "vs "}{g.opponent}</Link>{located && <span className="ml-1 text-xs text-white/50" title="Every shot placed on the court">●</span>}{fromHudl && <span className="ml-1 text-xs text-white/50" title="Zones from Hudl's shot chart">Hudl</span>}</td>
                    <td className="text-right">{pts ?? "–"}</td>
                    {ZONES.map((k) => <td key={k} className="text-right">{z[k].m}-{z[k].a} <span className="text-white/50">{fmtPct(z[k])}</span></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <h2 className="mb-2 font-semibold">Made baskets on film ({shots.length})</h2>
            <ul className="max-h-72 divide-y divide-line overflow-auto text-sm">
              {shots.map((s) => {
                const g = gameOf.get(s.id);
                return (
                  <li key={s.id} className="flex items-center gap-3 py-1.5">
                    <span className="w-24 font-mono text-white/60">{g?.game_date}</span>
                    <Link href={`/games/${s.game_id}/shots`} className="flex-1 hover:text-accent">{g ? `${g.location === "away" ? "@" : "vs"} ${g.opponent}` : ""} · {s.period ? `Q${s.period} ` : ""}{fmtTime(s.t)}</Link>
                    <span className="font-mono">+{s.points}</span>
                    <span className="w-20 text-right text-xs text-white/50">{s.fine ?? "no spot"}</span>
                  </li>
                );
              })}
              {!shots.length && <li className="py-2 muted">None confirmed yet. Confirm made baskets on each game page to see them here.</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
