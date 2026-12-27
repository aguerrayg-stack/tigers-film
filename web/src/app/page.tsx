import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/season";
import { loadBaskets, playersOf, rosterNames } from "@/lib/baskets";
import { basketFacts, currentSeason, isScouting, isUpcoming, loadGames, needsScore, recordOf } from "@/lib/games";
import GameRow, { gameName } from "@/components/GameRow";
import PlayerCard from "@/components/PlayerCard";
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
  const ours = games.filter((g) => !isScouting(g));
  const { w, l } = recordOf(ours.filter((g) => g.season === season));
  const next = ours.filter((g) => isUpcoming(g)).at(-1); // newest first, so the last one is the soonest
  const latest = ours.find((g) => g.clips > 0);
  const theirFilm = next && games.find((g) => isScouting(g) && g.clips > 0 && g.opponent.trim().toLowerCase() === next.opponent.trim().toLowerCase());
  const roster = await rosterNames(supabase, team.id, season);
  const players = playersOf(baskets.filter((e) => e.games.season === season), roster);

  // What only the coach can finish. Nothing left means the box goes away.
  const missing = games.filter((g) => needsScore(g)).length;
  const todo = !isCoach ? [] : [
    ...games.filter((g) => facts.get(g.id)?.toCheck).slice(0, 2).map((g) => {
      const n = facts.get(g.id)!.toCheck;
      return { n, what: `basket${n === 1 ? "" : "s"} to check`, where: isScouting(g) ? `${g.opponent} scouting film` : gameName(g), href: `/games/${g.id}`, go: "Check" };
    }),
    ...(missing ? [{ n: missing, what: `game${missing === 1 ? "" : "s"} missing a score`, where: "Your record is short without them", href: "/games?show=score", go: "Add" }] : []),
  ];

  return (
    <div className="space-y-7">
      <section className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-accent px-6 py-5 text-black">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-semibold">
            {next ? `Next game: ${fmtDate(next.game_date)}, ${next.location === "away" ? "away" : next.location === "neutral" ? "neutral site" : "home"}`
              : latest ? `Latest film: ${fmtDate(latest.game_date)}` : team.name}
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight">{next ? next.opponent : latest ? gameName(latest) : "Let's get to work"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {theirFilm && <Link href={`/games/${theirFilm.id}`} className={HERO_MAIN}>Watch their film</Link>}
          {latest && <Link href={`/games/${latest.id}`} className={theirFilm ? HERO_SIDE : HERO_MAIN}>{next ? "Our last game" : "Watch film"}</Link>}
          {!latest && !theirFilm && <Link href="/games" className={HERO_MAIN}>See games</Link>}
        </div>
      </section>

      {players.length > 0 && (
        <section>
          <Head title="Our players" href="/playlists" more="All playlists" />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {players.slice(0, 4).map((p) => <li key={p.jersey}><PlayerCard p={p} /></li>)}
          </ul>
        </section>
      )}

      <div className={`grid gap-7 ${todo.length ? "lg:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}>
        <section className="min-w-0">
          <Head title="Recent games" note={`${w}-${l}`} href="/games" more="All games" />
          <ul className="overflow-hidden rounded-2xl bg-panel [&>li:first-child]:border-t-0">
            {ours.filter((g) => !isUpcoming(g)).slice(0, 5).map((g) => <GameRow key={g.id} g={g} clips={g.clips} toCheck={0} isCoach={isCoach} />)}
          </ul>
        </section>
        {todo.length > 0 && (
          <section>
            <Head title="To do" />
            <ul className="overflow-hidden rounded-2xl bg-panel [&>li:first-child]:border-t-0">
              {todo.map((t) => (
                <li key={t.href} className="flex items-center gap-3 border-t border-line px-4 py-3">
                  <span className="w-8 shrink-0 text-2xl font-bold tabular-nums">{t.n}</span>
                  <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">{t.what}</span><span className="block text-[13px] text-white/60">{t.where}</span></span>
                  <Link href={t.href} className="btn-ghost shrink-0 py-1.5" aria-label={`${t.go}: ${t.n} ${t.what}`}>{t.go}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

const HERO = "rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-black focus-visible:outline-none";
const HERO_MAIN = `${HERO} bg-background text-white hover:bg-panel-2`;
const HERO_SIDE = `${HERO} border border-black/50 hover:bg-black/10`;

function Head({ title, note, href, more }: { title: string; note?: string; href?: string; more?: string }) {
  return (
    <div className="mb-2.5 flex items-baseline gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {note && <span className="text-white/60 tabular-nums">{note}</span>}
      {href && <Link href={href} className="ml-auto text-sm text-white/60 hover:text-accent">{more}</Link>}
    </div>
  );
}
