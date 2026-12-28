import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { isFreeThrow, loadBaskets, opponentRosters, playersOf, pointsPerGame, rosterNames, scoutHref, scoutedTeams } from "@/lib/baskets";
import { habits, loadClipTags } from "@/lib/clipTags";
import { currentSeason } from "@/lib/games";
import PlayerCard from "@/components/PlayerCard";
import { createPlaylist } from "../actions";

export const metadata = { title: "Playlists" };

/** Playlists the "Make player playlists" button builds: one player in one game. */
const ONE_GAME = /^#\d+.*: made baskets vs /;

/** Columns of player cards. */
const CARDS = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4";

export default async function Playlists({ searchParams }: PageProps<"/playlists">) {
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const [{ data }, baskets] = await Promise.all([
    supabase.from("playlists").select("id, name, description, playlist_items(events(type))").eq("team_id", team.id).order("created_at", { ascending: false }),
    loadBaskets(supabase, team.id),
  ]);
  const season = currentSeason(baskets.filter((e) => e.games.kind !== "scouting").map((e) => e.games));
  const [{ show: want }, roster, oppRosters, ppg] = await Promise.all([
    searchParams, rosterNames(supabase, team.id, season), opponentRosters(supabase, team.id, season), pointsPerGame(supabase, team.id, season),
  ]);
  const players = playersOf(baskets.filter((e) => e.games.season === season), roster);
  const scouted = scoutedTeams(baskets, season, oppRosters);
  const all = (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, description: p.description as string | null, clips: (p.playlist_items as unknown as { events: { type: string } | null }[]).filter((i) => i.events && !isFreeThrow(i.events)).length }));
  const mine = all.filter((p) => !ONE_GAME.test(p.name)), oneGame = all.filter((p) => ONE_GAME.test(p.name));
  const show = want === "scout" || want === "team" ? want : "ours";
  const tabs = [["ours", "Our players", players.length], ["scout", "Scout players", scouted.reduce((n, t) => n + t.players.length, 0)], ["team", "Team playlists", mine.length]] as const;
  const tags = show === "team" ? {} : await loadClipTags(supabase, (show === "ours" ? players.flatMap((p) => p.clips) : scouted.flatMap((t) => t.clips)).map((e) => e.game_id));
  const note = (list: { id: string }[]) => habits(list.map((e) => e.id), tags);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="mb-3 text-2xl font-bold">Playlists</h1>
        <nav aria-label="Which playlists" className="flex flex-wrap gap-1 text-sm">
          {tabs.map(([k, label, n]) => (
            <Link key={k} href={k === "ours" ? "/playlists" : `/playlists?show=${k}`} aria-current={show === k ? "page" : undefined} className={`seg ${show === k ? "seg-on" : ""}`}>{label} <span className="opacity-60">{n}</span></Link>
          ))}
        </nav>
      </div>

      {show === "ours" && (players.length ? (
        <ul className={CARDS}>
          {players.map((p) => <li key={p.jersey}><PlayerCard p={p} ppg={ppg.get(p.jersey)} note={note(p.clips)} /></li>)}
        </ul>
      ) : <p className="rounded-2xl bg-panel p-4 muted">No confirmed baskets yet. Confirm who scored on a game&apos;s Film tab and that player shows up here.</p>)}

      {show === "scout" && !scouted.length && <p className="rounded-2xl bg-panel p-4 muted">No scouting film yet. Add a game, pick Scouting film as its type, and their players show up here.</p>}
      {show === "scout" && scouted.map((t) => {
        const href = scoutHref(t.name);
        return (
          <section key={t.name}>
            <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-lg font-bold">{t.name}</h2>
              <p className="muted">{t.games.length} game{t.games.length === 1 ? "" : "s"} on film</p>
              <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
                <Link href={`${href}?view=report`} className="btn-ghost py-1.5">Scouting report</Link>
                {t.clips.length > 0 && <Link href={href} className="btn py-1.5">Watch the whole team</Link>}
              </span>
            </div>
            {t.players.length > 0 && (
              <ul className={CARDS}>
                {t.players.map((p) => <li key={p.jersey}><PlayerCard p={p} href={scoutHref(t.name, p.jersey)} note={note(p.clips)} /></li>)}
              </ul>
            )}
            {[...t.toCheck].map(([id, n]) => (
              <p key={id} className="mt-2.5 text-sm text-white/60">
                {n} basket{n === 1 ? "" : "s"} {n === 1 ? "has" : "have"} no scorer yet. <Link href={`/games/${id}`} className="text-accent hover:underline">Pick who scored</Link> and {n === 1 ? "it joins" : "they join"} these playlists.
              </p>
            ))}
          </section>
        );
      })}

      {show === "team" && (
        <section>
          {mine.length > 0 && <List items={mine} />}
        {role === "coach" && (
          <form action={createPlaylist} className="mt-3 flex max-w-xl flex-wrap gap-2">
            <input name="name" className="input flex-1 basis-56" placeholder="New playlist, like Transition defense" aria-label="New playlist name" required />
            <button className="btn-ghost">Create</button>
          </form>
        )}
        {!mine.length && role !== "coach" && <p className="muted">None yet.</p>}
        </section>
      )}

      {show === "team" && oneGame.length > 0 && (
        <details>
          <summary className="cursor-pointer text-white/60 hover:text-white">One player, one game ({oneGame.length})</summary>
          <div className="mt-3"><List items={oneGame} /></div>
        </details>
      )}
    </div>
  );
}

function List({ items }: { items: { id: string; name: string; description: string | null; clips: number }[] }) {
  return (
    <ul className="overflow-hidden rounded-2xl bg-panel [&>li:first-child]:border-t-0">
      {items.map((p) => (
        <li key={p.id} className="border-t border-line">
          <Link href={`/playlists/${p.id}`} className="flex items-center gap-4 px-4 py-2.5 text-sm hover:bg-white/[0.03] hover:text-accent">
            <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
            <span className="shrink-0 text-white/60">{p.clips} clip{p.clips === 1 ? "" : "s"}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
