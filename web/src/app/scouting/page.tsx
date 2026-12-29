import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { inGame, loadBaskets, sameTeam, scoutedTeams } from "@/lib/baskets";
import { isScouting, loadGames } from "@/lib/games";
import { gameStills } from "@/lib/stills";
import { GAME_CARDS, ScoutGameCard } from "@/components/GameCard";

export const metadata = { title: "Scouting" };

/** Every game with film of a team we scout. Our own games stay under Games. */
export default async function Scouting() {
  const { supabase, team, role } = await getSession();
  if (!team) redirect("/");
  const [games, baskets] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id)]);
  const teams = new Map([...new Set(games.map((g) => g.season))].map((s) => [s, scoutedTeams(baskets, s, [])]));
  // Scouting film, and a game we played once their scorers are named: it's film of them too.
  const list = games.flatMap((g) => {
    const t = teams.get(g.season)?.find((x) => sameTeam(x.name, g.opponent) && x.games.includes(g.id));
    return isScouting(g) || t ? [{ g, t: t && inGame(t, g.id) }] : [];
  });
  // Film of two other teams first; games of ours sit apart so the two don't mix.
  const parts = [{ title: null, list: list.filter(({ g }) => isScouting(g)) }, { title: "Teams we played", list: list.filter(({ g }) => !isScouting(g)) }].filter((p) => p.list.length);
  const stills = await gameStills(supabase, baskets, list.map(({ g }) => g.id));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-bold">Scouting</h1>
        <p className="hidden muted sm:block">Pick a game to see their players.</p>
        {role === "coach" && <Link href="/games/new?kind=scouting" className="btn-ghost ml-auto py-1.5">Add scouting film</Link>}
      </div>
      {parts.map(({ title, list }) => (
        <section key={title}>
          {title && <h2 className="mb-2.5 text-lg font-bold">{title}</h2>}
          <ul className={GAME_CARDS}>
            {list.map(({ g, t }) => <li key={g.id}><ScoutGameCard g={g} team={t} us={team.short_name || team.name} still={stills.get(g.id)} /></li>)}
          </ul>
        </section>
      ))}
      {!list.length && <p className="rounded-2xl bg-panel p-4 muted">No scouting film yet. Add film of two other teams, or name the scorers for a team you played, and the game shows up here.</p>}
    </div>
  );
}
