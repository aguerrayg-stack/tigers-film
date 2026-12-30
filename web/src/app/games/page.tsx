import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets } from "@/lib/baskets";
import { basketFacts, currentSeason, isScouting, isUpcoming, loadGames, needsScore, recordOf } from "@/lib/games";
import { gameStills } from "@/lib/stills";
import { TeamTabs } from "@/components/ScoutTabs";
import GameCard, { GAME_CARDS, SmallGameCard } from "@/components/GameCard";

export const metadata = { title: "Games" };

const SMALL = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4";

/** Our own games. Film of other teams is under Scouting. */
export default async function Games({ searchParams }: PageProps<"/games">) {
  const { supabase, team, role } = await getSession();
  if (!team) redirect("/");
  const sp = await searchParams;
  if (sp.show === "scouting") redirect("/scouting"); // where that list used to be
  await io(); // which games are upcoming depends on today's date
  const [every, baskets] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id)]);
  const games = every.filter((g) => !isScouting(g)), facts = basketFacts(baskets);
  const missing = games.filter((g) => needsScore(g)), scoring = sp.show === "score";
  const hasFilm = (g: (typeof games)[number]) => g.clips > 0 || ["waiting", "processing", "error"].includes(g.film_status);
  const next = games.filter((g) => isUpcoming(g)).reverse(), film = games.filter((g) => !isUpcoming(g) && hasFilm(g)), rest = games.filter((g) => !isUpcoming(g) && !hasFilm(g));
  const stills = scoring ? new Map() : await gameStills(supabase, baskets, film.map((g) => g.id));
  const season = currentSeason(games);
  const { w, l } = recordOf(games.filter((g) => g.season === season));
  return (
    <div className="space-y-6">
      <TeamTabs at="games" />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-bold">Games</h1>
        <span className="muted">{season} record {w}-{l}</span>
        {(missing.length > 0 || scoring) && (
          <nav className="flex gap-1 text-sm sm:ml-auto" aria-label="Which games">
            {([["/games", "All games", games.length, false], ["/games?show=score", "Missing a score", missing.length, true]] as const).map(([href, label, n, on]) => (
              <Link key={href} href={href} aria-current={scoring === on ? "page" : undefined} className={`seg ${scoring === on ? "seg-on" : ""}`}>{label} <span className="opacity-70">{n}</span></Link>
            ))}
          </nav>
        )}
      </div>

      {scoring ? (
        <>
          {missing.some((g) => facts.get(g.id)?.score) && <p className="muted">Scores already filled in were read off the scoreboard in the film. Check them before you save.</p>}
          {missing.length ? (
            <ul className={SMALL}>{missing.map((g) => <li key={g.id}><SmallGameCard g={g} askScore={role === "coach"} score={facts.get(g.id)?.score} /></li>)}</ul>
          ) : <p className="rounded-2xl bg-panel p-4 muted">Every game has its final score.</p>}
        </>
      ) : (
        <>
          {!games.length && <p className="rounded-2xl bg-panel p-4 muted">No games yet.</p>}
          {next.length > 0 && <Section title="Coming up"><ul className={SMALL}>{next.map((g) => <li key={g.id}><SmallGameCard g={g} upcoming /></li>)}</ul></Section>}
          {film.length > 0 && (
            <Section title={next.length ? "On film" : null}>
              <ul className={GAME_CARDS}>{film.map((g) => <li key={g.id}><GameCard g={g} clips={g.clips} toCheck={facts.get(g.id)?.toCheck ?? 0} still={stills.get(g.id)} /></li>)}</ul>
            </Section>
          )}
          {rest.length > 0 && <Section title="No film yet"><ul className={SMALL}>{rest.map((g) => <li key={g.id}><SmallGameCard g={g} /></li>)}</ul></Section>}
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string | null; children: React.ReactNode }) {
  return <section>{title && <h2 className="mb-2.5 text-lg font-bold">{title}</h2>}{children}</section>;
}
