import Link from "next/link";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets, makes, opponentRosters, sameTeam, scoutHref, scoutedTeams } from "@/lib/baskets";
import { isScouting, loadGames } from "@/lib/games";
import { latestTeams, roomHref, sharedTeams } from "@/lib/scoutRoom";
import { fmtDate } from "@/lib/season";
import { gameStills } from "@/lib/stills";
import { count } from "@/components/GameCard";
import NextGame from "@/components/NextGame";
import Thumb from "@/components/Thumb";
import { createTeam } from "./actions";

/** The main menu: who we play next, what is left to tag, and every team on film. */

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

  await io(); // who we play next depends on today's date
  const [games, baskets, shared] = await Promise.all([loadGames(supabase, team.id), loadBaskets(supabase, team.id), sharedTeams(supabase, team.id)]);
  const teams = latestTeams(games, baskets, shared), [first, ...others] = teams;
  if (!first) redirect("/scouting"); // it says how to start
  const isCoach = role === "coach", season = first.games[0].season;
  const [rosters, stills] = await Promise.all([opponentRosters(supabase, team.id, season), gameStills(supabase, baskets, teams.map((t) => t.games[0].id))]);
  const known = scoutedTeams(baskets, season, rosters), t = known.find((x) => sameTeam(x.name, first.name));
  const against = (g: (typeof games)[number]) => (isScouting(g) ? g.other_team || "other team" : team.short_name || team.name);
  const top = (t?.players ?? []).map((p) => ({ jersey: p.jersey, name: p.name, points: makes(p.baskets).points })).sort((a, b) => b.points - a.points).slice(0, 4);
  const toTag = teams.flatMap((x) => x.games.flatMap((g) => {
    const left = known.find((k) => sameTeam(k.name, x.name))?.toCheck.get(g.id) ?? 0;
    return left ? [{ id: g.id, team: x.name, against: against(g), left, href: `${isScouting(g) ? `/scouting/${g.id}/film` : `/games/${g.id}`}?tab=film` }] : [];
  }));
  const left = toTag.reduce((n, x) => n + x.left, 0), still = stills.get(first.games[0].id), film = first.games.length;

  return (
    <div data-room className="room room-home">
      <section aria-label={first.next ? "Next game" : "Newest film"} className="home-next">
        <div className="home-pic" aria-hidden="true">{still && <Thumb event={still.event} url={still.url} className="h-full w-full !aspect-auto !rounded-none" />}</div>
        <p className="home-tag"><span>{first.next ? "Next game" : "Newest film"}</span></p>
        <h1 className={first.name.length > 8 ? "long" : ""}>{first.name}</h1>
        <p className="room-when">{first.next ? `${fmtDate(first.next.game_date)}, ${first.next.location === "away" ? "away" : first.next.location === "neutral" ? "neutral site" : "home"}. ${count(film, "game")} on film`
          : film > 1 ? `${film} games on film` : `vs ${against(first.games[0])}, ${fmtDate(first.games[0].game_date)}`}</p>
        {isCoach && <div><NextGame key={first.next?.id ?? "none"} team={first.name} back="/" next={first.next} /></div>}
        <div className="home-go">
          <Link href={roomHref(first)} className="room-go display">Open scout room</Link>
          {!!t?.baskets.length && <Link href={scoutHref(first.name)} className="btn-ghost">Watch clips</Link>}
          <Link href={`${scoutHref(first.name)}?view=report`} className="btn-ghost">Report</Link>
        </div>
      </section>

      <div className="home-side">
        {isCoach && (
          <section aria-label="Tag film" className="home-tagfilm">
            <h2 className="display">{left ? <><b>{left}</b> to tag</> : "All tagged"}</h2>
            {left ? (
              <ul>{toTag.slice(0, 4).map((x) => <li key={x.id}><Link href={x.href}><span>{x.team} vs {x.against}</span><b>{x.left}</b></Link></li>)}</ul>
            ) : <p>Every basket on film has a scorer.</p>}
          </section>
        )}
        {top.length > 0 && (
          <section aria-label="Top scorers" className="home-top">
            <h2 className="display">Top scorers</h2>
            <ul>{top.map((p) => <li key={p.jersey}><Link href={scoutHref(first.name, p.jersey)}><b className="display">{p.jersey}</b><span>{p.name || `Number ${p.jersey}`}</span><span className="home-pts"><b className="display">{p.points}</b> pts</span></Link></li>)}</ul>
          </section>
        )}
      </div>

      {others.length > 0 && (
        <nav aria-label="Other teams" className="room-teams">
          {others.map((x) => {
            const s = stills.get(x.games[0].id);
            return (
              <Link key={x.name} href={roomHref(x)} className="room-team">
                {s && <Thumb event={s.event} url={s.url} className="room-pic" />}
                <span className="room-label"><b className="display">{x.name}</b><span>{x.next ? `Next: ${fmtDate(x.next.game_date)}` : x.games.length > 1 ? `${x.games.length} games` : isScouting(x.games[0]) ? `vs ${against(x.games[0])}` : `Played ${fmtDate(x.games[0].game_date)}`}</span></span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
