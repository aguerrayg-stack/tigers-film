import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { gameAgainst, inGame, loadBaskets, opponentRosters, otherTeam, scoredOn, scoutHref, scoutedTeams } from "@/lib/baskets";
import { loadTags } from "@/lib/clipTags";
import { currentSeason } from "@/lib/games";
import { loadScoutReports, reportFolder } from "@/lib/scoutReports";
import ScoutReport from "@/components/ScoutReport";
import ScoutHead from "@/components/ScoutHead";
import ShareScout from "@/components/ShareScout";
import PlaylistPlayer from "@/components/PlaylistPlayer";

export const metadata = { title: "Scouting playlist" };

/** A scouted team's made baskets from every game with film of them: the whole team, or one player. And the scouting report on them. */
export default async function ScoutingPlaylist({ params, searchParams }: PageProps<"/playlists/scouting/[team]">) {
  const name = decodeURIComponent((await params).team), { player, view, game } = await searchParams;
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const baskets = await loadBaskets(supabase, team.id);
  // A game asked for brings its own season; otherwise this one.
  const asked = typeof game === "string" ? baskets.find((e) => e.game_id === game)?.games : undefined;
  const season = asked?.season ?? currentSeason(baskets.filter((e) => e.games.kind !== "scouting").map((e) => e.games));
  const t = scoutedTeams(baskets, season, await opponentRosters(supabase, team.id, season)).find((x) => x.name === name);
  const only = typeof game === "string" && t?.games.includes(game) ? game : undefined;
  const seen = t && only ? inGame(t, only) : t;
  const p = seen?.players.find((x) => x.jersey === player);
  if (!t || !seen || (player && !p)) notFound();
  const isCoach = role === "coach", report = view === "report" && !p;
  const onThem = scoredOn(baskets, t.name, season).filter((e) => !only || e.game_id === only), other = view === "other" && !p && onThem.length > 0;
  const list = report ? [] : other ? onThem : p?.baskets ?? seen.baskets;
  const theirs = new Set(t.baskets.map((e) => e.id));
  const [{ labels: tags, tally }, reports] = await Promise.all([loadTags(supabase, (isCoach ? [...t.baskets, ...list] : list).map((e) => e.game_id)), report ? loadScoutReports(supabase, team.id, t.name, isCoach) : {}]);
  const us = team.short_name || team.name;
  return (
    <div data-wide className="space-y-3 pt-4">
      <ScoutHead team={seen} at={report ? "report" : other ? "other" : p ?? "all"} back={{ href: `/scouting/${only ?? t.games[0]}${only || t.games.length < 2 ? "" : "?games=all"}`, label: "Back to their players" }}
        links={{ report: `${scoutHref(t.name)}?view=report`, all: scoutHref(t.name, undefined, only), other: onThem.length ? { href: `${scoutHref(t.name)}?view=other${only ? `&game=${only}` : ""}`, label: otherTeam(onThem) } : null, player: (j) => scoutHref(t.name, j, only) }}>
        {only && !report && <span className="text-sm text-white/60">vs {gameAgainst(asked!, us)}{t.games.length > 1 && <>, <Link href={scoutHref(t.name, p?.jersey)} className="text-accent hover:underline">see all {t.games.length} games</Link></>}</span>}
        {isCoach && <ShareScout teamId={team.id} opponent={t.name} season={season} tallyTags={tally.filter((r) => theirs.has(r.event_id))} eventIds={[...theirs]} />}
      </ScoutHead>
      {report ? <ScoutReport folder={reportFolder(team.id, t.name)} reports={reports} isCoach={isCoach} /> : <PlaylistPlayer key={`${other ? "other" : p?.jersey ?? "all"} ${only ?? ""}`} filters names={!p && (!other || onThem.every((e) => e.jersey_read))} tags={tags} isCoach={false}
        items={list.map((e) => ({ id: e.id, note: null, events: { ...e, games: { ...e.games, opponent: other ? t.name : gameAgainst(e.games, us) } } }))} />}
    </div>
  );
}
