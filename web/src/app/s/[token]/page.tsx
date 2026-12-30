import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { gameAgainst, otherTeam, type Basket } from "@/lib/baskets";
import { habits } from "@/lib/clipTags";
import { loadScoutReports, REPORT_BUCKET, reportFolder } from "@/lib/scoutReports";
import { codesIn } from "@/lib/shareCode";
import { fmtDate } from "@/lib/season";
import { gameStills } from "@/lib/stills";
import { filmLinks, loadShared } from "@/lib/sharedScout";
import type { Game } from "@/lib/types";
import ClipLinks from "@/components/ClipLinks";
import GameScoring from "@/components/GameScoring";
import Thumb from "@/components/Thumb";
import PlayerCard from "@/components/PlayerCard";
import PlayTypes from "@/components/PlayTypes";
import PlaylistPlayer from "@/components/PlaylistPlayer";
import SeveralTeams from "@/components/SeveralTeams";
import ScoutHead from "@/components/ScoutHead";
import ScoutReport from "@/components/ScoutReport";

export const metadata: Metadata = { title: "Scouting playlist", robots: { index: false, follow: false }, referrer: "no-referrer" };

const LinkOff = () => (
  <div className="mx-auto mt-10 max-w-md card text-center">
    <h1 className="text-xl font-bold">This link is off</h1>
    <p className="mt-1 muted">Ask your coach for a new one.</p>
  </div>
);

/** What players see from the coach's link, with no login: the scouted team's players, their clips, and the players' page. */
export default async function SharedScout({ params, searchParams }: PageProps<"/s/[token]">) {
  await connection(); // the coach can turn the link off at any time
  const [{ token }, { player, view, game }] = await Promise.all([params, searchParams]);
  const codes = codesIn(token);
  if (codes.length > 1) {
    const teams = (await Promise.all(codes.map(async (code) => {
      const s = await loadShared(code);
      if (!s) return null;
      const game = s.team.games[0];
      const [reports, stills] = await Promise.all([loadScoutReports(s.supabase, s.teamId, s.team.name, false), gameStills(s.supabase, s.team.baskets, [game])]);
      return { code, team: s.team, hasReport: !!reports.players, still: stills.get(game) };
    }))).filter((x) => x !== null);
    return teams.length ? <SeveralTeams teams={teams} /> : <LinkOff />;
  }
  const shared = await loadShared(token);
  if (!shared) {
    return <LinkOff />;
  }
  const { supabase, team: t, tags, rows, against, us, teamId } = shared;
  const home = `/s/${token}`;
  const reports = await loadScoutReports(supabase, teamId, t.name, false);
  // Both teams' baskets are needed for the score, so only games with the other team's are offered.
  const scoringGames = [...new Map(against.map((e) => [e.game_id, e])).values()].filter((e) => t.games.includes(e.game_id));
  const links = { report: reports.players ? `${home}?view=report` : null, stats: `${home}?view=stats`, all: `${home}?view=all`, scoring: scoringGames.length ? `${home}?view=scoring` : null, other: against.length ? { href: `${home}?view=other`, label: otherTeam(against) } : null, player: (j: string) => `${home}?player=${encodeURIComponent(j)}` };
  const back = { href: home, label: "Back to all players" };
  const p = t.players.find((x) => x.jersey === player);

  if (view === "report" && reports.players) {
    const { data } = await supabase.storage.from(REPORT_BUCKET).createSignedUrl(reports.players.path, 12 * 3600);
    return (
      <div data-wide className="space-y-3">
        <ScoutHead team={t} at="report" links={links} back={back} />
        <ScoutReport folder={reportFolder(teamId, t.name)} reports={reports} isCoach={false} url={data?.signedUrl} />
      </div>
    );
  }
  if (view === "stats") {
    const events = t.baskets.map((e) => ({ ...e, title: `${e.extra?.scorer_label || `#${e.jersey_read}`} +${e.points}` }));
    return (
      <div data-wide className="space-y-3">
        <ScoutHead team={t} at="stats" links={links} back={back} />
        <ClipLinks links={await filmLinks(supabase, events)}>
          <div className="mx-auto max-w-6xl">
            <PlayTypes shared isCoach={false} events={events} plays={[]} tagRows={rows} teamTags={[]} ourName={us}
              game={{ id: t.games[0], opponent: t.name, kind: "scouting", film_source: null, film_url: null } as Game} />
          </div>
        </ClipLinks>
      </div>
    );
  }
  if (view === "scoring" && scoringGames.length) {
    const one = scoringGames.length === 1 ? scoringGames[0] : scoringGames.find((e) => e.game_id === game);
    const vs = (e: Basket) => gameAgainst(e.games, us);
    if (!one) {
      return (
        <div className="space-y-3">
          <ScoutHead team={t} at="scoring" links={links} back={back} />
          <p className="muted">Pick a game to watch every {t.name} basket in order, with the score building.</p>
          <ul className="flex flex-wrap gap-2">
            {scoringGames.map((e) => <li key={e.game_id}><Link className="btn-ghost" href={`${links.scoring}&game=${e.game_id}`}>vs {vs(e)}, {fmtDate(e.games.game_date)}</Link></li>)}
          </ul>
        </div>
      );
    }
    const both = [...t.baskets, ...against].filter((e) => e.game_id === one.game_id);
    return (
      <ClipLinks links={await filmLinks(supabase, both)}>
        <GameScoring baskets={both} tags={tags} names={{ us: vs(one), opp: t.name }} back={home} />
      </ClipLinks>
    );
  }
  if (view === "other" && against.length) {
    return (
      <div data-wide className="space-y-3">
        <ScoutHead team={t} at="other" links={links} back={back} />
        <ClipLinks links={await filmLinks(supabase, against)}>
          <PlaylistPlayer key="other" filters names={against.every((e) => e.jersey_read)} tags={tags} isCoach={false}
            items={against.map((e) => ({ id: e.id, note: null, events: { ...e, games: { ...e.games, opponent: t.name } } }))} />
        </ClipLinks>
      </div>
    );
  }
  if (p || view === "all") {
    const list = p?.baskets ?? t.baskets;
    return (
      <div data-wide className="space-y-3">
        <ScoutHead team={t} at={p ?? "all"} links={links} back={back} />
        <ClipLinks links={await filmLinks(supabase, list)}>
          <PlaylistPlayer key={p?.jersey ?? "all"} filters names={!p} tags={tags} isCoach={false}
            items={list.map((e) => ({ id: e.id, note: null, events: { ...e, games: { ...e.games, opponent: gameAgainst(e.games, us) } } }))} />
        </ClipLinks>
      </div>
    );
  }
  const still = (await gameStills(supabase, t.baskets, [t.games[0]])).get(t.games[0]);
  return (
    <div className="space-y-5">
      <div className="link-head">
        {still && <Thumb event={still.event} url={still.url} className="link-film" />}
        <div>
          <h1>{t.name}</h1>
          <p className="mt-2 font-condensed text-lg leading-snug font-semibold text-white/85">{t.games.length} game{t.games.length === 1 ? "" : "s"} on film. Tap a player to watch how they score.</p>
        </div>
        <span className="mt-5 flex flex-wrap gap-x-3 gap-y-2.5">
          {links.report && <Link href={links.report} className="btn-ghost">Scouting report</Link>}
          <Link href={links.stats} className="btn-ghost">Stats</Link>
          {links.scoring && <Link href={links.scoring} className="btn-ghost">Scoring progression</Link>}
          {links.other && <Link href={links.other.href} className="btn-ghost">{links.other.label} baskets</Link>}
          <Link href={links.all} className="btn order-first">Watch the whole team</Link>
        </span>
      </div>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {t.players.map((x) => <li key={x.jersey}><PlayerCard p={x} assists={t.players.some((y) => y.assists > 0)} href={links.player(x.jersey)} note={habits(x.baskets.map((e) => e.id), tags)} /></li>)}
      </ul>
    </div>
  );
}
