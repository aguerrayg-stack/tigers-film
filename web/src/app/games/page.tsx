import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets } from "@/lib/baskets";
import { basketFacts, currentSeason, isScouting, isUpcoming, loadGames, needsScore, recordOf } from "@/lib/games";
import GameRow from "@/components/GameRow";

export const metadata = { title: "Games" };

const SHOW = [["ours", "Our games"], ["scouting", "Scouting"], ["score", "Missing a score"]] as const;

export default async function Games({ searchParams }: PageProps<"/games">) {
  const { supabase, team, role } = await getSession();
  if (!team) redirect("/");
  const sp = await searchParams;
  await io(); // which games are upcoming depends on today's date
  const [games, baskets] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id)]);
  const facts = basketFacts(baskets);
  const lists = { ours: games.filter((g) => !isScouting(g)), scouting: games.filter(isScouting), score: games.filter((g) => needsScore(g)) };
  const show = SHOW.find(([k]) => k === sp.show)?.[0] ?? "ours";
  const season = currentSeason(games);
  const { w, l } = recordOf(games.filter((g) => g.season === season));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-bold">Games</h1>
        <span className="muted">{season} record {w}-{l}</span>
      </div>
      <nav className="flex flex-wrap gap-1 text-sm" aria-label="Which games">
        {SHOW.filter(([k]) => k !== "score" || lists.score.length || show === "score").map(([k, label]) => (
          <Link key={k} href={k === "ours" ? "/games" : `/games?show=${k}`} aria-current={show === k ? "page" : undefined}
            className={`seg ${show === k ? "seg-on" : ""}`}>{label} <span className="opacity-70">{lists[k].length}</span></Link>
        ))}
      </nav>
      {show === "score" && lists.score.some((g) => facts.get(g.id)?.score) && <p className="muted">Scores already filled in were read off the scoreboard in the film. Check them before you save.</p>}
      {lists[show].length ? (
        <ul className="overflow-hidden rounded-2xl bg-panel [&>li:first-child]:border-t-0">
          {lists[show].map((g) => (
            <GameRow key={g.id} g={g} clips={g.clips} toCheck={facts.get(g.id)?.toCheck ?? 0} score={facts.get(g.id)?.score}
              isCoach={role === "coach"} upcoming={isUpcoming(g)} askScore={show === "score"} />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl bg-panel p-4 muted">
          {show === "score" ? "Every game has its final score." : show === "scouting" ? "No scouting film yet. Add a game and pick Scouting film as its type." : "No games yet."}
        </p>
      )}
    </div>
  );
}
