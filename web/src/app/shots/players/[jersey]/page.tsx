import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { fmtTime, seasonFor } from "@/lib/season";
import { loadSeason } from "@/lib/seasonShots";
import { ZONES, addZones, emptyZones, filmShots, fmtPct, zonesOfLine } from "@/lib/shots";
import ShotChart from "@/components/ShotChart";

export default async function PlayerShots({ params, searchParams }: PageProps<"/shots/players/[jersey]">) {
  const { jersey: raw } = await params;
  const jersey = decodeURIComponent(raw);
  const { supabase, team } = await getSession();
  if (!team) notFound();
  const sp = await searchParams;
  await io(); // the default season depends on today's date
  const season = typeof sp.season === "string" ? sp.season : seasonFor(new Date());
  const { lines, events } = await loadSeason(supabase, team.id, season);
  const mine = lines.filter((l) => l.side === "us" && !l.is_team_total && l.jersey_number === jersey);
  if (!mine.length) notFound();
  const name = mine[0].name ?? "";

  const total = emptyZones();
  let unknown2a = 0;
  const rows = mine.map((l) => ({ l, z: zonesOfLine(l) }));
  for (const { l, z } of rows) {
    addZones(total, z);
    if (!z.known) unknown2a += Math.max(0, (l.fga ?? 0) - (l.fg3a ?? 0) - z.rim.a - z.mid.a);
  }
  const shots = filmShots(events.filter((e) => e.side === "us" && e.extra?.scorer_key?.startsWith(`us:${jersey}:`)));
  const gameOf = new Map(events.map((e) => [e.id, e.games]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href={`/shots?season=${season}`} className="muted hover:text-white">← Season</Link>
        <h1 className="text-2xl font-bold">#{jersey} {name}</h1>
        <span className="muted">{season} · {mine.length} game{mine.length > 1 ? "s" : ""} · {mine.reduce((s, l) => s + (l.pts ?? 0), 0)} pts</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card"><ShotChart title={`#${jersey} ${name} · season`} zones={total} unknown2a={unknown2a} shots={shots} /></section>
        <div className="space-y-4">
          <section className="card overflow-x-auto">
            <h2 className="mb-2 font-semibold">Game by game</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-white/60">
                <tr><th className="py-1">Date</th><th>Opponent</th><th className="text-right">PTS</th>
                  <th className="text-right">Rim</th><th className="text-right">Mid</th><th className="text-right">3PT</th></tr>
              </thead>
              <tbody className="font-mono">
                {rows.map(({ l, z }) => (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-1">{l.games.game_date}</td>
                    <td className="font-sans"><Link className="hover:text-accent" href={`/games/${l.game_id}/shots`}>{l.games.location === "away" ? "@ " : "vs "}{l.games.opponent}</Link></td>
                    <td className="text-right">{l.pts}</td>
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
