import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { rosterNames } from "@/lib/baskets";
import { getSession } from "@/lib/supabase/server";
import { fmtDate, seasonFor } from "@/lib/season";
import { loadSeason } from "@/lib/seasonShots";
import { ZONES, addZones, emptyZones, filmShots, zonesOfLine, zonesOfShots } from "@/lib/shots";
import SeasonChart from "@/components/SeasonChart";
import PlayerHead from "@/components/PlayerHead";

export default async function PlayerShots({ params, searchParams }: PageProps<"/shots/players/[jersey]">) {
  const { jersey: raw } = await params;
  const jersey = decodeURIComponent(raw);
  const { supabase, team } = await getSession();
  if (!team) notFound();
  const sp = await searchParams;
  await io(); // the default season depends on today's date
  const season = typeof sp.season === "string" ? sp.season : seasonFor(new Date());
  const [{ lines, events, located, hudl }, names] = await Promise.all([loadSeason(supabase, team.id, season), rosterNames(supabase, team.id, season)]);
  const mine = lines.filter((l) => l.side === "us" && !l.is_team_total && l.jersey_number === jersey);
  const placed = located.filter((s) => s.side === "us" && s.jersey === jersey);
  // Hudl's zones count only for games with no placed spots for our side.
  const placedGames = new Set(located.filter((s) => s.side === "us").map((s) => s.game_id));
  const hudlMine = hudl.filter((s) => s.side === "us" && s.jersey === jersey && !placedGames.has(s.game_id));
  const spots = [...placed, ...hudlMine];
  if (!mine.length && !spots.length) notFound();
  const name = names.get(jersey) || mine[0]?.name || spots[0]?.player_name || "";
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
  const onFilm = events.some((e) => e.side === "us" && e.jersey_read === jersey);
  const pts = mine.reduce((n, l) => n + (l.pts ?? 0), 0);

  return (
    <div data-wide className="space-y-4 pt-4">
      <PlayerHead jersey={jersey} name={name} season={season} on="chart" film={onFilm}
        note={`${rows.length} game${rows.length === 1 ? "" : "s"}${mine.length ? `, ${(pts / mine.length).toFixed(1)} points a game` : ""}`} />
      <SeasonChart sides={[{ label: name, zones: total, unknown2a, attempts: placed, zoneShots: spots, shots }]}>
        <section className="overflow-x-auto rounded-2xl bg-panel p-4">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-white/60">
              <tr><th className="pb-1.5 text-left text-base font-bold text-white">Games</th><th className="pl-3 text-right font-normal">Pts</th>
                <th className="pl-3 text-right font-normal">Rim</th><th className="pl-3 text-right font-normal">Mid</th><th className="pl-3 text-right font-normal">3PT</th></tr>
            </thead>
            <tbody>
              {rows.map(({ id, game_id, games: g, pts, z }) => (
                <tr key={id} className="border-t border-line">
                  <td className="py-1.5"><Link className="font-semibold hover:text-accent" href={`/games/${game_id}?tab=shots`}>{g.location === "away" ? "at " : "vs "}{g.opponent}</Link> <span className="text-xs whitespace-nowrap text-white/50">{fmtDate(g.game_date)}</span></td>
                  <td className="pl-3 text-right font-bold">{pts ?? "–"}</td>
                  {ZONES.map((k) => <td key={k} className="pl-3 text-right whitespace-nowrap">{z[k].m}-{z[k].a}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </SeasonChart>
    </div>
  );
}
