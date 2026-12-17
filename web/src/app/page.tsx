import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { createTeam } from "./actions";

const FILM_LABEL: Record<string, string> = {
  none: "No film", waiting: "Waiting for Mac", processing: "Processing", ready: "Clips ready", error: "Film error",
};

export default async function Home() {
  const { supabase, user, team, role } = await getSession();
  if (!user) redirect("/login");

  if (!team) {
    return (
      <div className="mx-auto mt-10 max-w-md card">
        <h1 className="mb-2 text-xl font-bold">Set up your team</h1>
        <p className="mb-4 muted">You become the team&apos;s coach. You can invite assistants and players later.</p>
        <form action={createTeam} className="space-y-3">
          <div><label className="label">Team name</label><input name="name" className="input" defaultValue="Mercedes Tigers Boys Varsity" required /></div>
          <div><label className="label">Short name</label><input name="short" className="input" defaultValue="Mercedes" /></div>
          <button className="btn">Create team</button>
        </form>
      </div>
    );
  }

  const { data: games } = await supabase
    .from("games")
    .select("id, game_date, opponent, location, kind, our_score, opp_score, film_status, events(count), player_game_stats(count)")
    .eq("team_id", team.id)
    .order("game_date", { ascending: false });

  return (
    <div>
      <div className="mb-5 flex items-center">
        <h1 className="text-2xl font-bold">Games</h1>
        {role === "coach" && <Link href="/games/new" className="btn ml-auto">+ Add game</Link>}
      </div>
      {!games?.length && <p className="card muted">No games yet. Add one, import its Tiger Tally file, and pick its film on your Mac.</p>}
      <ul className="space-y-2">
        {games?.map((g) => {
          const result = g.our_score != null && g.opp_score != null
            ? `${g.our_score > g.opp_score ? "W" : g.our_score < g.opp_score ? "L" : "T"} ${g.our_score}-${g.opp_score}` : "";
          const clips = (g.events as unknown as { count: number }[])[0]?.count ?? 0;
          const hasTally = ((g.player_game_stats as unknown as { count: number }[])[0]?.count ?? 0) > 0;
          return (
            <li key={g.id}>
              <Link href={`/games/${g.id}`} className="card flex flex-wrap items-center gap-x-4 gap-y-1 hover:border-accent">
                <span className="w-28 font-mono text-sm text-white/70">{g.game_date}</span>
                <span className="font-semibold">{g.location === "away" ? "@ " : "vs "}{g.opponent}</span>
                {g.kind !== "game" && <span className="rounded bg-white/10 px-2 text-xs">{g.kind}</span>}
                <span className="font-mono">{result}</span>
                <span className="ml-auto flex gap-3 text-xs text-white/60">
                  <span>{hasTally ? "Tally ✓" : "No Tally"}</span>
                  <span>{clips} clips</span>
                  <span>{FILM_LABEL[g.film_status] ?? g.film_status}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
