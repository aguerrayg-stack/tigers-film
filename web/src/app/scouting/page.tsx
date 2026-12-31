import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets } from "@/lib/baskets";
import { currentSeason, loadGames } from "@/lib/games";
import { roomHref, roomTeams, sharedTeams } from "@/lib/scoutRoom";

export const metadata = { title: "Scout room" };

/** Opens the scout room on the next team we play that has film, or the newest film. */
export default async function Scouting() {
  const { supabase, team, role } = await getSession();
  if (!team) redirect("/");
  await io(); // who we play next depends on today's date
  const [games, baskets, shared] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id), sharedTeams(supabase, team.id)]);
  const seasons = [...new Set([currentSeason(games), ...games.map((g) => g.season)])];
  const first = seasons.map((s) => roomTeams(games, baskets, s, shared)[0]).find(Boolean);
  if (first) redirect(roomHref(first));
  return (
    <div className="mx-auto mt-10 max-w-md card text-center">
      <h1>No scouting film yet</h1>
      <p className="mt-1 mb-4 muted">Add film of a team you want to scout and it shows up here.</p>
      {role === "coach" && <Link href="/games/new" className="btn">Add film</Link>}
    </div>
  );
}
