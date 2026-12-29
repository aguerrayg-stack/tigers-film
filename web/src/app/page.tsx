import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/season";
import { loadBaskets, sameTeam, scoutedTeams } from "@/lib/baskets";
import { basketFacts, currentSeason, isScouting, isUpcoming, loadGames, needsScore, recordOf } from "@/lib/games";
import { gameStills } from "@/lib/stills";
import GameCard, { GAME_CARDS, gameName, resultOf } from "@/components/GameCard";
import Thumb from "@/components/Thumb";
import { createTeam } from "./actions";

export default async function Home() {
  const { supabase, user, team, role } = await getSession();
  if (!user) redirect("/login");

  if (!team) {
    return (
      <div className="mx-auto mt-10 max-w-md card">
        <p className="eyebrow">Welcome to War Room</p>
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

  await io(); // the next game depends on today's date
  const isCoach = role === "coach";
  const [games, baskets] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id)]);
  if (!games.length) {
    return (
      <div className="mx-auto mt-10 max-w-md card text-center">
        <h1 className="text-xl font-bold">No games yet</h1>
        <p className="mt-1 mb-4 muted">Add a game, then pick its film on your Mac.</p>
        {isCoach && <Link href="/games/new" className="btn">Add your first game</Link>}
      </div>
    );
  }

  const season = currentSeason(games);
  const facts = basketFacts(baskets);
  const ours = games.filter((g) => !isScouting(g)); // other teams' film has its own page
  const { w, l } = recordOf(ours.filter((g) => g.season === season));
  const next = ours.filter((g) => isUpcoming(g)).at(-1); // newest first, so the last one is the soonest
  const [latest, ...older] = ours.filter((g) => g.clips > 0);
  const recent = (next ? [latest, ...older] : older).filter(Boolean).slice(0, 4);
  // Film of the next opponent, when there is some.
  const scout = next && scoutedTeams(baskets, season, []).find((t) => t.players.length && sameTeam(t.name, next.opponent));
  const cover = scout?.games[0] ?? latest?.id;
  const stills = await gameStills(supabase, baskets, [...(cover ? [cover] : []), ...recent.map((g) => g.id)]);
  const still = cover ? stills.get(cover) : undefined;
  const result = !next && latest ? resultOf(latest) : null;

  // What only the coach can finish. Nothing left means the line goes away.
  const missing = ours.filter((g) => needsScore(g)).length, checks = ours.reduce((n, g) => n + (facts.get(g.id)?.toCheck ?? 0), 0);
  const todo = !isCoach ? [] : [
    ...(next ? [] : [{ what: "Add your next game", href: "/games/new" }]),
    ...(checks ? [{ what: `${checks} basket${checks === 1 ? "" : "s"} to check`, href: "/games" }] : []),
    ...(missing ? [{ what: `${missing} game${missing === 1 ? "" : "s"} missing a score`, href: "/games?show=score" }] : []),
  ];

  return (
    <div className="space-y-6">
      <section className="relative flex min-h-72 flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-br from-accent/40 to-panel p-5 sm:min-h-80 sm:p-8">
        {still && <Thumb event={still.event} url={still.url} className="!absolute inset-0 aspect-auto h-full w-full" />}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/80 to-transparent to-60%" aria-hidden="true" />
        <div className="relative">
          <p className="font-semibold text-accent">
            {next ? `Next game: ${fmtDate(next.game_date)}, ${next.location === "away" ? "away" : next.location === "neutral" ? "neutral site" : "home"}`
              : latest ? `Latest game: ${fmtDate(latest.game_date)}` : team.name}
          </p>
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{next ? next.opponent : latest ? gameName(latest) : "Let's get to work"}</h1>
          {result && <p className={`mt-1 text-2xl font-bold tabular-nums ${result.color}`}>{result.text}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {scout && <Link href={`/scouting/${scout.games[0]}`} className={HERO_MAIN}>Scout their players</Link>}
            {latest && <Link href={`/games/${latest.id}`} className={scout ? HERO_SIDE : HERO_MAIN}>{next ? "Watch our last game" : "Watch film"}</Link>}
            {!latest && !scout && <Link href="/games" className={HERO_MAIN}>See games</Link>}
          </div>
        </div>
      </section>

      {recent.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-baseline gap-3">
            <h2 className="text-lg font-bold">Recent games</h2>
            <span className="text-white/60 tabular-nums">{w}-{l}</span>
            <Link href="/games" className="ml-auto text-sm text-white/60 hover:text-accent">All games</Link>
          </div>
          <ul className={GAME_CARDS}>{recent.map((g) => <li key={g.id}><GameCard g={g} clips={g.clips} toCheck={0} still={stills.get(g.id)} /></li>)}</ul>
        </section>
      )}

      {todo.length > 0 && (
        <nav aria-label="To do" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-white/60">
          <span className="font-semibold text-white/80">To do</span>
          {todo.map((t) => <Link key={t.href} href={t.href} className="py-1 underline decoration-white/25 underline-offset-4 hover:text-accent">{t.what}</Link>)}
        </nav>
      )}
    </div>
  );
}

const HERO = "rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
const HERO_MAIN = `${HERO} bg-accent text-black hover:brightness-110`;
const HERO_SIDE = `${HERO} border border-white/40 bg-black/40 hover:bg-white/15`;
