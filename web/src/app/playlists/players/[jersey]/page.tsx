import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets, playersOf, rosterNames } from "@/lib/baskets";
import { currentSeason } from "@/lib/games";
import PlaylistPlayer from "@/components/PlaylistPlayer";

export const metadata = { title: "Player playlist" };

export default async function PlayerPlaylist({ params }: PageProps<"/playlists/players/[jersey]">) {
  const jersey = decodeURIComponent((await params).jersey);
  const { supabase, team } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const baskets = (await loadBaskets(supabase, team.id, jersey)).filter((e) => e.games.kind !== "scouting");
  const season = currentSeason(baskets.map((e) => e.games));
  const [roster, { count }] = await Promise.all([
    rosterNames(supabase, team.id, season),
    supabase.from("player_game_stats").select("id, games!inner(team_id, season, kind)", { count: "exact", head: true })
      .eq("games.team_id", team.id).eq("games.season", season).neq("games.kind", "scouting").eq("side", "us").eq("jersey_number", jersey),
  ]);
  const p = playersOf(baskets.filter((e) => e.games.season === season), roster)[0];
  if (!p) notFound();
  return (
    <div data-wide className="space-y-3 pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/playlists" aria-label="Back to playlists" className="text-2xl leading-none text-white/50 hover:text-accent">‹</Link>
        <span className="text-2xl font-bold text-accent tabular-nums">#{p.jersey}</span>
        <h1 className="text-2xl font-bold">{p.name}</h1>
        {!!count && <Link href={`/shots/players/${encodeURIComponent(jersey)}?season=${season}`} className="btn-ghost ml-auto py-1.5">Shot chart</Link>}
      </div>
      <PlaylistPlayer filters items={p.baskets.map((e) => ({ id: e.id, note: null, events: e }))} isCoach={false} />
    </div>
  );
}
