import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets, opponentRosters, sameTeam, scoutHref, scoutedTeams, type Basket } from "@/lib/baskets";
import { oncePerFoul } from "@/lib/fouls";
import { currentSeason, loadGames } from "@/lib/games";
import { roomTeams, sharedTeams } from "@/lib/scoutRoom";
import { createPlaylist } from "../actions";

export const metadata = { title: "Playlists" };

/** Lists an older button made, one player in one game. Players' playlists build themselves now. */
const ONE_GAME = /: made baskets vs /;
const clipsOf = (list: Basket[]) => oncePerFoul(list, (e) => e).clips.length;

/** Every scouted team's playlists on one page, and the lists the coach made. */
export default async function Playlists() {
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const [{ data }, games, baskets, shared] = await Promise.all([
    supabase.from("playlists").select("id, name, description, playlist_items(count)").eq("team_id", team.id).order("created_at", { ascending: false }),
    loadGames(supabase, team.id), loadBaskets(supabase, team.id), sharedTeams(supabase, team.id),
  ]);
  const season = currentSeason(games);
  const known = scoutedTeams(baskets, season, await opponentRosters(supabase, team.id, season));
  const teams = roomTeams(games, baskets, season, shared).flatMap((r) => { const t = known.find((x) => sameTeam(x.name, r.name)); return t?.players.length ? [t] : []; });
  const mine = (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, description: p.description as string | null, clips: (p.playlist_items as unknown as { count: number }[])[0]?.count ?? 0 }))
    .filter((p) => !ONE_GAME.test(p.name));

  return (
    <div className="space-y-8">
      <h1>Playlists</h1>
      {teams.map((t) => (
        <section key={t.name} aria-label={t.name}>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="display !text-3xl">{t.name}</h2>
            <Link href={scoutHref(t.name)} className="btn">Whole team, {clipsOf(t.baskets)} clips</Link>
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {t.players.map((p) => (
              <li key={p.jersey}>
                <Link href={scoutHref(t.name, p.jersey)} className="group flex h-full items-center gap-3 bg-panel px-3 py-2.5 transition hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-white">
                  <span className="display w-11 shrink-0 text-4xl group-hover:text-accent">{p.jersey}</span>
                  <span className="min-w-0 font-condensed text-lg leading-tight font-bold break-words">{p.name || `Number ${p.jersey}`}<span className="block text-base font-semibold text-white/60">{clipsOf(p.baskets)} clip{clipsOf(p.baskets) === 1 ? "" : "s"}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!teams.length && <p className="bg-panel p-4 text-white/70">No scouting playlists yet. Name who scored on a team&apos;s film and each player shows up here.</p>}

      {(mine.length > 0 || role === "coach") && (
        <section aria-label="Your own lists">
          <h2 className="mb-3">Your own lists</h2>
          {mine.length > 0 && (
            <ul className="divide-y divide-line bg-panel">
              {mine.map((p) => (
                <li key={p.id}>
                  <Link href={`/playlists/${p.id}`} className="flex flex-wrap items-baseline gap-x-3 px-4 py-3 hover:text-accent">
                    <span className="font-semibold">{p.name}</span><span className="muted">{p.clips} clip{p.clips === 1 ? "" : "s"}</span>{p.description && <span className="muted">{p.description}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {role === "coach" && (
            <form action={createPlaylist} className="mt-3 flex max-w-xl flex-wrap gap-2">
              <input name="name" className="input flex-1 basis-56" placeholder="New playlist, like Transition defense" aria-label="New playlist name" required />
              <button className="btn-ghost">Create</button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
