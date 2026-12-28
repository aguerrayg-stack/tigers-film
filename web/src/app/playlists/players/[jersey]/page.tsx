import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets, playersOf, rosterNames } from "@/lib/baskets";
import { loadClipTags } from "@/lib/clipTags";
import { currentSeason } from "@/lib/games";
import PlayerHead from "@/components/PlayerHead";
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
  if (!p?.clips.length) notFound();
  const tags = await loadClipTags(supabase, p.clips.map((e) => e.game_id));
  return (
    <div data-wide className="space-y-3 pt-4">
      <PlayerHead jersey={p.jersey} name={p.name} season={season} on="film" chart={!!count} />
      <PlaylistPlayer filters tags={tags} items={p.clips.map((e) => ({ id: e.id, note: null, events: e }))} isCoach={false} />
    </div>
  );
}
