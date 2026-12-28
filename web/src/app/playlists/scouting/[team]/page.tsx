import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { gameAgainst, loadBaskets, opponentRosters, scoutHref, scoutedTeams } from "@/lib/baskets";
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
  const name = decodeURIComponent((await params).team), { player, view } = await searchParams;
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const baskets = await loadBaskets(supabase, team.id);
  // The same season the Playlists page shows.
  const season = currentSeason(baskets.filter((e) => e.games.kind !== "scouting").map((e) => e.games));
  const t = scoutedTeams(baskets, season, await opponentRosters(supabase, team.id, season)).find((x) => x.name === name);
  const p = t?.players.find((x) => x.jersey === player);
  if (!t || (player && !p)) notFound();
  const isCoach = role === "coach", report = view === "report" && !p;
  const list = report ? [] : p?.baskets ?? t.baskets;
  const theirs = new Set(t.baskets.map((e) => e.id));
  const [{ labels: tags, tally }, reports] = await Promise.all([loadTags(supabase, (isCoach ? t.baskets : list).map((e) => e.game_id)), report ? loadScoutReports(supabase, team.id, t.name, isCoach) : {}]);
  const us = team.short_name || team.name;
  return (
    <div data-wide className="space-y-3 pt-4">
      <ScoutHead team={t} at={report ? "report" : p ?? "all"} back={{ href: "/playlists?show=scout", label: "Back to playlists" }}
        links={{ report: `${scoutHref(t.name)}?view=report`, all: scoutHref(t.name), player: (j) => scoutHref(t.name, j) }}>
        {isCoach && <ShareScout teamId={team.id} opponent={t.name} season={season} tallyTags={tally.filter((r) => theirs.has(r.event_id))} eventIds={[...theirs]} />}
      </ScoutHead>
      {report ? <ScoutReport folder={reportFolder(team.id, t.name)} reports={reports} isCoach={isCoach} /> : <PlaylistPlayer key={p?.jersey ?? "all"} filters names={!p} tags={tags} isCoach={false}
        items={list.map((e) => ({ id: e.id, note: null, events: { ...e, games: { ...e.games, opponent: gameAgainst(e.games, us) } } }))} />}
    </div>
  );
}
