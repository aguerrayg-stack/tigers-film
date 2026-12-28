import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/season";
import { isOurs, loadBaskets, opponentRosters, playersOf, pointsPerGame, rosterNames, sameTeam, scoutHref, scoutedTeams } from "@/lib/baskets";
import { habits, loadClipTags } from "@/lib/clipTags";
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
  const [roster, oppRosters, ppg] = await Promise.all([rosterNames(supabase, team.id, season), opponentRosters(supabase, team.id, season), pointsPerGame(supabase, team.id, season)]);
  const players = playersOf(baskets.filter((e) => e.games.season === season), roster).slice(0, 4);
  // The next opponent if there's film of them, else the team scouted last.
  const teams = scoutedTeams(baskets, season, oppRosters).filter((t) => t.players.length);
  const scout = (next && teams.find((t) => sameTeam(t.name, next.opponent))) ?? teams[0];
  const isNext = !!next && !!scout && sameTeam(scout.name, next.opponent);
  const theirs = scout?.players.slice(0, 4) ?? [];
  // A picture from the film for the top of the page.
  const shots = (isNext ? scout.baskets : baskets.filter((e) => e.game_id === latest?.id)).filter((e) => e.clip_status === "ready" && e.clip_path && e.type === "made_fg");
  const still = shots.find(isOurs) ?? shots[0];
  const [tags, picture] = await Promise.all([
    loadClipTags(supabase, [...players, ...theirs].flatMap((p) => p.baskets).map((e) => e.game_id)),
    still ? supabase.storage.from("clips").createSignedUrl(still.clip_path!, 60 * 60).then(({ data }) => data?.signedUrl ?? null) : null,
  ]);
  const note = (list: { id: string }[]) => habits(list.map((e) => e.id), tags);

  // What only the coach can finish. Nothing left means the box goes away.
  const missing = games.filter((g) => needsScore(g)).length;
  const todo: { n: number | null; what: string; where: string; href: string; go: string }[] = !isCoach ? [] : [
    ...(next ? [] : [{ n: null, what: "No next game yet", where: "Add it and it leads this page", href: "/games/new", go: "Add" }]),
    ...games.filter((g) => facts.get(g.id)?.toCheck).slice(0, 2).map((g) => {
      const n = facts.get(g.id)!.toCheck;
      return { n, what: `basket${n === 1 ? "" : "s"} to check`, where: isScouting(g) ? `${g.opponent} scouting film` : gameName(g), href: `/games/${g.id}`, go: "Check" };
    }),
    ...(missing ? [{ n: missing, what: `game${missing === 1 ? "" : "s"} missing a score`, where: "Your record is short without them", href: "/games?show=score", go: "Add" }] : []),
  ];

  return (
    <div className="space-y-7">
      <div className={`grid gap-4 ${todo.length ? "lg:grid-cols-[minmax(0,1fr)_21rem]" : ""}`}>
        <section className="relative flex min-h-56 flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-br from-accent/40 to-panel p-5 sm:p-6">
          {picture && <video src={`${picture}#t=3`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-background/20" aria-hidden="true" />
          <div className="relative">
            <p className="text-sm font-semibold text-accent">
              {next ? `Next game: ${fmtDate(next.game_date)}, ${next.location === "away" ? "away" : next.location === "neutral" ? "neutral site" : "home"}`
                : latest ? `Latest film: ${fmtDate(latest.game_date)}` : team.name}
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{next ? next.opponent : latest ? gameName(latest) : "Let's get to work"}</h1>
            <div className="mt-3 flex flex-wrap gap-2">
              {isNext && <Link href={scoutHref(scout.name)} className={HERO_MAIN}>Watch their baskets</Link>}
              {latest && <Link href={`/games/${latest.id}`} className={isNext ? HERO_SIDE : HERO_MAIN}>{next ? "Our last game" : "Watch film"}</Link>}
              {!latest && !isNext && <Link href="/games" className={HERO_MAIN}>See games</Link>}
            </div>
          </div>
        </section>
        {todo.length > 0 && (
          <section className="flex flex-col rounded-2xl bg-panel px-4 py-3">
            <h2 className="pb-1 font-bold">To do</h2>
            <ul className="flex flex-1 flex-col justify-evenly">
              {todo.map((t) => (
                <li key={t.href} className="flex items-center gap-3 border-t border-line py-2">
                  {t.n != null && <span className="min-w-7 shrink-0 text-xl font-bold tabular-nums">{t.n}</span>}
                  <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">{t.what}</span><span className="block truncate text-[13px] text-white/60">{t.where}</span></span>
                  <Link href={t.href} className="btn-ghost shrink-0 py-1.5" aria-label={`${t.go}: ${t.n ?? ""} ${t.what}`}>{t.go}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {theirs.length > 0 && (
        <section>
          <Head title={`Scouting ${scout!.name}`} href="/playlists?show=scout" more="See all" />
          <ul className={CARDS}>{theirs.map((p) => <li key={p.jersey}><PlayerCard p={p} href={scoutHref(scout!.name, p.jersey)} note={note(p.baskets)} /></li>)}</ul>
        </section>
      )}

      {players.length > 0 && (
        <section>
          <Head title="Our players" href="/playlists" more="See all" />
          <ul className={CARDS}>{players.map((p) => <li key={p.jersey}><PlayerCard p={p} ppg={ppg.get(p.jersey)} note={note(p.baskets)} /></li>)}</ul>
        </section>
      )}

      <section>
        <Head title="Recent games" note={`${w}-${l}`} href="/games" more="All games" />
        <ul className="overflow-hidden rounded-2xl bg-panel [&>li:first-child]:border-t-0">
          {ours.filter((g) => !isUpcoming(g)).slice(0, 5).map((g) => <GameRow key={g.id} g={g} clips={g.clips} toCheck={0} isCoach={isCoach} />)}
        </ul>
      </section>
    </div>
  );
}

/** One row of four on a laptop, two by two on a phone. */
const CARDS = "grid grid-cols-2 gap-3 lg:grid-cols-4";
const HERO = "rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
const HERO_MAIN = `${HERO} bg-accent text-black hover:brightness-110`;
const HERO_SIDE = `${HERO} border border-white/40 bg-black/40 hover:bg-white/15`;

function Head({ title, note, href, more }: { title: string; note?: string; href?: string; more?: string }) {
  return (
    <div className="mb-2.5 flex items-baseline gap-3">
      <h2 className="min-w-0 truncate text-lg font-bold">{title}</h2>
      {note && <span className="text-white/60 tabular-nums">{note}</span>}
      {href && <Link href={href} className="ml-auto shrink-0 text-sm text-white/60 hover:text-accent">{more}</Link>}
    </div>
  );
}
