import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { inGame, loadBaskets, opponentRosters, sameTeam, scoutHref, scoutedTeams } from "@/lib/baskets";
import { habits, loadClipTags } from "@/lib/clipTags";
import { isScouting, loadGames } from "@/lib/games";
import { fmtDate } from "@/lib/season";
import { theirResult } from "@/components/GameCard";
import GameVisuals from "@/components/GameVisuals";
import ZoneBoard from "@/components/ZoneBoard";
import { loadScoutStats } from "@/lib/scoutStats";
import PlayerCard from "@/components/PlayerCard";

export const metadata = { title: "Scouting" };

/** One scouted game: a card for each of their players who scored in it, or in every game of theirs on film. */
export default async function ScoutedGame({ params, searchParams }: PageProps<"/scouting/[id]">) {
  const { id } = await params, every = (await searchParams).games === "all";
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  const [games, baskets] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id)]);
  const g = games.find((x) => x.id === id);
  if (!g) notFound();
  const t = scoutedTeams(baskets, g.season, await opponentRosters(supabase, team.id, g.season)).find((x) => sameTeam(x.name, g.opponent));
  if (!t && !isScouting(g)) notFound();
  const theirs = games.filter((x) => t?.games.includes(x.id)), all = every && theirs.length > 1;
  const show = t && (all ? t : inGame(t, id));
  const inView = all ? theirs : [g];
  const [tags, stats] = await Promise.all([loadClipTags(supabase, show?.games ?? []), loadScoutStats(supabase, inView)]);
  const against = (x: typeof g) => (isScouting(x) ? x.other_team || "other team" : team.short_name || team.name);
  const film = isScouting(g) ? `/scouting/${id}/film` : `/games/${id}`;
  const left = show ? [...show.toCheck.values()].reduce((a, b) => a + b, 0) : 0;
  const only = all ? undefined : id;
  const howMany = theirs.length === 2 ? "Both" : `All ${theirs.length}`;
  const seg = (on: boolean) => ({ className: `seg shrink-0 ${on ? "seg-on" : ""}`, "aria-current": on ? ("page" as const) : undefined });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">
            <Link href="/scouting" aria-label="Back to scouting" className="mr-2 text-white/50 hover:text-accent">‹</Link>
            {g.opponent}{!all && <span className="font-normal text-white/50"> vs {against(g)}</span>}
          </h1>
          <p className="muted">{all ? `${howMany} games on film` : [theirResult(g), fmtDate(g.game_date)].filter(Boolean).join(", ")}</p>
        </div>
        <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {!all && show && show.baskets.length > 0 && <Link href={`${film}?watch=scoring`} className="btn-ghost">Scoring progression</Link>}
          {role === "coach" && !all && <Link href={film} className="btn-ghost">Film and tags</Link>}
          {t && <Link href={`${scoutHref(t.name)}?view=report`} className="btn-ghost">Scouting report</Link>}
          {show && show.baskets.length > 0 && <Link href={scoutHref(show.name, undefined, only)} className="btn order-first sm:order-none">Watch the whole team</Link>}
        </span>
      </div>

      {theirs.length > 1 && (
        <nav aria-label="Which game" className="flex flex-wrap gap-1 text-sm">
          {theirs.map((x) => <Link key={x.id} href={`/scouting/${x.id}`} {...seg(!all && x.id === id)}>vs {against(x)}</Link>)}
          <Link href={`/scouting/${id}?games=all`} {...seg(all)}>{howMany} games</Link>
        </nav>
      )}

      {show && show.players.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {show.players.map((p) => <li key={p.jersey}><PlayerCard p={p} assists={show.players.some((x) => x.assists > 0)} href={scoutHref(show.name, p.jersey, only)} note={habits(p.baskets.map((e) => e.id), tags)} /></li>)}
        </ul>
      )}
      {left > 0 ? [...show!.toCheck].map(([game, n]) => (
        <p key={game} className="rounded-2xl bg-panel p-4 text-sm text-white/70">
          {n} basket{n === 1 ? "" : "s"} {n === 1 ? "has" : "have"} no scorer yet. <Link href={isScouting(games.find((x) => x.id === game)!) ? `/scouting/${game}/film` : `/games/${game}`} className="font-semibold text-accent hover:underline">Pick who scored</Link> and {n === 1 ? "it joins" : "they join"} their player cards.
        </p>
      )) : !show?.players.length && (
        <p className="rounded-2xl bg-panel p-4 text-sm text-white/70">No baskets from this film yet. <Link href={`${film}?tab=setup`} className="font-semibold text-accent hover:underline">Go to Setup</Link></p>
      )}
      {stats.scores.some((s) => s.side === "opp") && (
        <div className="space-y-4 pt-2">
          <GameVisuals scores={stats.scores} names={{ opp: g.opponent, us: all ? "Opponents" : against(g) }} lead="opp" flow={false} both={false}
            court={stats.shots.length > 0 && (
              <ZoneBoard shots={stats.shots} makesOnly={stats.makesOnly}
                note={[
                  stats.readByFilm > 0 && `${stats.readByFilm} of these zones were read from the film, so a few may be off. Fix one with the Zone button on its clip.`,
                  stats.noZone > 0 && `${stats.made - stats.noZone} of ${stats.made} made baskets have a zone. Pick the rest while you tag.`,
                ].filter(Boolean).join(" ") || undefined} />
            )} />
          {!stats.shots.length && <p className="rounded-2xl bg-panel p-4 text-sm text-white/70">Want their shot zones here? <Link href={film} className="font-semibold text-accent hover:underline">Open the film</Link> and pick a zone for each basket, or have your Mac read them: Setup, then Read zones from film.</p>}
        </div>
      )}
    </div>
  );
}
