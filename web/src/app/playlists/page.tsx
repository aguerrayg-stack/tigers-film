import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { loadBaskets, opponentRosters, playersOf, rosterNames, scoutedTeams } from "@/lib/baskets";
import { countTags, loadClipTags } from "@/lib/clipTags";
import { currentSeason } from "@/lib/games";
import PlayerCard from "@/components/PlayerCard";
import { createPlaylist } from "../actions";

export const metadata = { title: "Playlists" };

/** Playlists the "Make player playlists" button builds: one player in one game. */
const ONE_GAME = /^#\d+.*: made baskets vs /;

export default async function Playlists() {
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const [{ data }, baskets] = await Promise.all([
    supabase.from("playlists").select("id, name, description, playlist_items(count)").eq("team_id", team.id).order("created_at", { ascending: false }),
    loadBaskets(supabase, team.id),
  ]);
  const season = currentSeason(baskets.filter((e) => e.games.kind !== "scouting").map((e) => e.games));
  const [roster, oppRosters] = await Promise.all([rosterNames(supabase, team.id, season), opponentRosters(supabase, team.id, season)]);
  const players = playersOf(baskets.filter((e) => e.games.season === season), roster);
  const scouted = scoutedTeams(baskets, season, oppRosters);
  const tags = await loadClipTags(supabase, scouted.flatMap((t) => t.games));
  /** "Drove right 3, Cut 2": how they score, not what defense they saw. */
  const habits = (ids: string[]) => countTags(ids, tags).filter(([t]) => !/^(vs |ft$)/i.test(t)).slice(0, 2).map(([t, n]) => `${t} ${n}`).join(", ");
  const all = (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, description: p.description as string | null, clips: (p.playlist_items as unknown as { count: number }[])[0]?.count ?? 0 }));
  const mine = all.filter((p) => !ONE_GAME.test(p.name)), oneGame = all.filter((p) => ONE_GAME.test(p.name));

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-bold">Playlists</h1>
        <p className="mt-1 mb-4 muted">Confirm who scored and the clip joins that player&apos;s playlist by itself. Season {season}.</p>
        {players.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {players.map((p) => <li key={p.jersey}><PlayerCard p={p} /></li>)}
          </ul>
        ) : <p className="rounded-2xl bg-panel p-4 muted">No confirmed baskets yet. Confirm who scored on a game&apos;s Film tab and that player shows up here.</p>}
      </section>

      {scouted.map((t) => {
        const href = `/playlists/scouting/${encodeURIComponent(t.name)}`;
        return (
          <section key={t.name}>
            <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-lg font-bold">Scouting {t.name}</h2>
              <p className="muted">{t.games.length} game{t.games.length === 1 ? "" : "s"}</p>
              {t.baskets.length > 0 && <Link href={href} className="text-sm font-semibold text-accent hover:underline sm:ml-auto">Watch all {t.baskets.length} baskets</Link>}
            </div>
            {t.players.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {t.players.map((p) => <li key={p.jersey}><PlayerCard p={p} href={`${href}?player=${encodeURIComponent(p.jersey)}`} note={habits(p.baskets.map((e) => e.id))} /></li>)}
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

      <section>
        <h2 className="mb-2.5 text-lg font-bold">Team playlists</h2>
        {mine.length > 0 && <List items={mine} />}
        {role === "coach" && (
          <form action={createPlaylist} className="mt-3 flex max-w-xl flex-wrap gap-2">
            <input name="name" className="input flex-1 basis-56" placeholder="New playlist, like Transition defense" aria-label="New playlist name" required />
            <button className="btn-ghost">Create</button>
          </form>
        )}
        {!mine.length && role !== "coach" && <p className="muted">None yet.</p>}
      </section>

      {oneGame.length > 0 && (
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
