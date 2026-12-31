import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { inGame, loadBaskets, makes, opponentRosters, sameTeam, scoutHref, scoutedTeams } from "@/lib/baskets";
import { habits, loadTags } from "@/lib/clipTags";
import { oncePerFoul } from "@/lib/fouls";
import { isScouting, loadGames } from "@/lib/games";
import { loadScoutStats } from "@/lib/scoutStats";
import { roomHref, roomTeams, sharedTeams, scoutMenu, type Tool } from "@/lib/scoutRoom";
import { fmtDate } from "@/lib/season";
import { gameStills } from "@/lib/stills";
import { theirResult } from "@/components/GameCard";
import GameVisuals from "@/components/GameVisuals";
import NextGame from "@/components/NextGame";
import PlayerSelect from "@/components/PlayerSelect";
import ShareScout from "@/components/ShareScout";
import Thumb from "@/components/Thumb";
import ZoneBoard from "@/components/ZoneBoard";

export const metadata = { title: "Scout room" };

/** The scout room: one team at a time, its players to pick from, and every tool for it in the menu. */
export default async function ScoutRoom({ params, searchParams }: PageProps<"/scouting/[id]">) {
  const { id } = await params, sp = await searchParams;
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // upcoming games depend on today's date
  const [games, baskets, shared] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id), sharedTeams(supabase, team.id)]);
  const g = games.find((x) => x.id === id);
  if (!g) notFound();
  const teams = roomTeams(games, baskets, g.season, shared), here = teams.find((x) => sameTeam(x.name, g.opponent));
  if (!here) notFound();
  const isCoach = role === "coach", view = (["shots", "stats", "share"] as const).find((v) => v === sp.view);
  if (view === "share" && !isCoach) redirect(`/scouting/${id}`);
  const t = scoutedTeams(baskets, g.season, await opponentRosters(supabase, team.id, g.season)).find((x) => sameTeam(x.name, g.opponent));
  const theirs = here.games, all = sp.games === "all" && theirs.length > 1;
  const show = t && (all ? t : inGame(t, id)), only = all ? undefined : id;
  const [{ labels: tags, tally }, stats, stills] = await Promise.all([
    loadTags(supabase, (view === "share" ? t : show)?.games ?? []), view === "shots" || view === "stats" ? loadScoutStats(supabase, all ? theirs : [g]) : null,
    gameStills(supabase, baskets, [id, ...teams.map((x) => x.games[0].id)]),
  ]);
  const against = (x: typeof g) => (isScouting(x) ? x.other_team || "other team" : team.short_name || team.name);
  const film = isScouting(g) ? `/scouting/${id}/film` : `/games/${id}`, toCheck = [...(show?.toCheck ?? [])], left = toCheck.reduce((n, [, x]) => n + x, 0);
  // With every game showing, the film tools open the first one that still has baskets to check.
  const work = games.find((x) => x.id === (all ? toCheck.find(([, n]) => n > 0)?.[0] ?? id : id)) ?? g;
  const menu = scoutMenu({ team: here.name, game: id, all, scouting: isScouting(g), isCoach, left })
    .map((m) => (m.key === "tag" ? { ...m, href: `${isScouting(work) ? `/scouting/${work.id}/film` : `/games/${work.id}`}?tab=film` } : m));
  const at: Tool = view ?? "players", howMany = theirs.length === 2 ? "Both" : `All ${theirs.length}`;
  const assists = !!show?.players.some((p) => p.assists > 0);
  const players = (show?.players ?? []).map((p) => {
    const m = makes(p.baskets);
    return { jersey: p.jersey, name: p.name, ...m, assists: assists ? p.assists : null, clips: oncePerFoul(p.baskets, (e) => e).clips.length,
      habits: habits(p.baskets.map((e) => e.id), tags).split(", ").filter(Boolean), href: scoutHref(show!.name, p.jersey, only) };
  }).sort((a, b) => b.points - a.points);
  const still = stills.get(id), hasPlayers = players.length > 0;
  const seg = (on: boolean) => ({ className: `seg shrink-0 ${on ? "seg-on" : ""}`, "aria-current": on ? ("page" as const) : undefined });

  return (
    <div data-room className={`room ${at === "players" ? "room-select" : "room-view"}`}>
      <div className="room-back" aria-hidden="true">{still && <Thumb event={still.event} url={still.url} className="h-full w-full !aspect-auto !rounded-none" />}</div>
      {at === "players" && hasPlayers && <div className="room-slash" aria-hidden="true" />}
      <div className="room-side">
        <h1 className={here.name.length > 8 ? "long" : ""}>{here.name}</h1>
        <p className="room-when">{here.next ? `${fmtDate(here.next.game_date)}, ${here.next.location === "away" ? "away" : here.next.location === "neutral" ? "neutral site" : "home"}${theirs.length > 1 ? "" : `. Film vs ${against(theirs[0])}`}`
          : all ? `${theirs.length} games on film` : [theirResult(g), `vs ${against(g)}`, fmtDate(g.game_date)].filter(Boolean).join(", ")}</p>
        {isCoach && <NextGame key={here.next?.id ?? "none"} team={here.name} back={`/scouting/${id}${all ? "?games=all" : ""}`} next={here.next} />}
        {theirs.length > 1 && (
          <nav aria-label="Which film" className="mt-2 -ml-2.5 flex flex-wrap gap-1">
            <Link href={`/scouting/${id}?games=all${view ? `&view=${view}` : ""}`} {...seg(all)}>{howMany} games</Link>
            {theirs.map((x) => <Link key={x.id} href={`/scouting/${x.id}${view ? `?view=${view}` : ""}`} {...seg(!all && x.id === id)}>vs {against(x)}</Link>)}
          </nav>
        )}
        <nav aria-label="Scouting tools" className="room-menu">
          {menu.map((m) => <Link key={m.key} href={m.href} aria-current={m.key === at ? "page" : undefined} className={`display ${m.key === at ? "on" : ""}`}><span>{m.label}</span>{m.note && <small>{m.note.split(" ")[0]}<i> to check</i></small>}</Link>)}
        </nav>
      </div>

      {at === "players" && (hasPlayers ? <PlayerSelect key={`${id} ${all}`} players={players} /> : (
        <div className="room-none">
          <p className="display text-4xl">{left ? `${left} baskets to check` : "No baskets yet"}</p>
          <p className="mt-2 mb-4">{left ? "Pick who scored and each player joins this screen." : "Link the film in Setup and your Mac finds the baskets."}</p>
          {isCoach && <Link href={left ? `${film}?tab=film` : `${film}?tab=setup`} className="btn">{left ? "Pick who scored" : "Go to Setup"}</Link>}
        </div>
      ))}

      {view === "share" && (
        <div className="room-body">
          <h2 className="mb-3">Share</h2>
          {t ? <ShareScout inline teamId={team.id} opponent={t.name} season={g.season} tallyTags={tally.filter((r) => t.baskets.some((e) => e.id === r.event_id))} eventIds={t.baskets.map((e) => e.id)} />
            : <p className="rounded-2xl bg-panel p-4">Name some scorers first, then there are clips to share.</p>}
        </div>
      )}
      {stats && (
        <div className="room-body space-y-4">
          {view === "shots" && (
            <>
              <div className="flex flex-wrap items-baseline gap-x-4"><h2>Shots</h2>{!all && <Link href={`${film}?tab=shots`} className="ml-auto text-white/70 hover:text-accent">Both teams&apos; shot charts</Link>}</div>
              {stats.shots.length > 0 ? (
                <div className="max-w-3xl"><ZoneBoard shots={stats.shots} makesOnly={stats.makesOnly}
                  note={[
                    stats.readByFilm > 0 && `${stats.readByFilm} of these zones were read from the film, so a few may be off. Fix one with the Zone button on its clip.`,
                    stats.noZone > 0 && `${stats.made - stats.noZone} of ${stats.made} made baskets have a zone. Pick the rest while you tag.`,
                  ].filter(Boolean).join(" ") || undefined} /></div>
              ) : <p className="rounded-2xl bg-panel p-4">No shot zones yet. <Link href={`${film}?tab=film`} className="font-semibold text-accent hover:underline">Open the film</Link> and pick a zone for each basket, or have your Mac read them: Setup, then Read zones from film.</p>}
            </>
          )}
          {view === "stats" && (
            <>
              <div className="flex flex-wrap items-baseline gap-x-4"><h2>Stats</h2>{!all && <Link href={`${film}?tab=stats`} className="ml-auto text-white/70 hover:text-accent">Box score and play types</Link>}</div>
              {stats.scores.some((s) => s.side === "opp") ? <GameVisuals scores={stats.scores} names={{ opp: g.opponent, us: all ? "Opponents" : against(g) }} lead="opp" flow={false} both={false} />
                : <p className="rounded-2xl bg-panel p-4">No baskets from this film yet.</p>}
            </>
          )}
        </div>
      )}

      <nav aria-label="Teams" className="room-teams">
        {teams.map((x) => {
          const s = stills.get(x.games[0].id), on = x === here;
          return (
            <Link key={x.name} href={roomHref(x)} aria-current={on ? "true" : undefined} className={on ? "room-team room-team-on" : "room-team"}>
              {s && <Thumb event={s.event} url={s.url} className="room-pic" />}
              <span className="room-label"><b className="display">{x.name}</b><span>{x.next ? `Next: ${fmtDate(x.next.game_date)}` : x.games.length > 1 ? `${x.games.length} games` : isScouting(x.games[0]) ? `vs ${against(x.games[0])}` : `Played ${fmtDate(x.games[0].game_date)}`}</span></span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
