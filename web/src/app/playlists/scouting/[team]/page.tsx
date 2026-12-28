import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { gameAgainst, loadBaskets, opponentRosters, scoutedTeams } from "@/lib/baskets";
import { loadClipTags } from "@/lib/clipTags";
import { currentSeason } from "@/lib/games";
import PlaylistPlayer from "@/components/PlaylistPlayer";

export const metadata = { title: "Scouting playlist" };

/** A scouted team's made baskets from every game with film of them: the whole team, or one player. */
export default async function ScoutingPlaylist({ params, searchParams }: PageProps<"/playlists/scouting/[team]">) {
  const name = decodeURIComponent((await params).team), { player } = await searchParams;
  const { supabase, team } = await getSession();
  if (!team) notFound();
  await io(); // the season depends on today's date
  const baskets = await loadBaskets(supabase, team.id);
  // The same season the Playlists page shows.
  const season = currentSeason(baskets.filter((e) => e.games.kind !== "scouting").map((e) => e.games));
  const t = scoutedTeams(baskets, season, await opponentRosters(supabase, team.id, season)).find((x) => x.name === name);
  const p = t?.players.find((x) => x.jersey === player);
  if (!t || (player && !p)) notFound();
  const list = p?.baskets ?? t.baskets;
  const tags = await loadClipTags(supabase, list.map((e) => e.game_id));
  const us = team.short_name || team.name, href = `/playlists/scouting/${encodeURIComponent(t.name)}`;
  const seg = (on: boolean) => ({ className: `seg shrink-0 py-1 ${on ? "seg-on" : ""}`, "aria-current": on ? ("page" as const) : undefined });
  return (
    <div data-wide className="space-y-3 pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link href="/playlists" aria-label="Back to playlists" className="text-2xl leading-none text-white/50 hover:text-accent">‹</Link>
        <h1 className="text-2xl font-bold">{t.name} {p && <span className="text-accent">#{p.jersey}{p.name && ` ${p.name}`}</span>}</h1>
        <nav aria-label="Players" className="flex max-w-full overflow-x-auto rounded-lg bg-panel p-0.5 text-sm sm:ml-auto">
          <Link href={href} {...seg(!p)}>Everyone</Link>
          {[...t.players].sort((a, b) => Number(a.jersey) - Number(b.jersey)).map((x) => <Link key={x.jersey} href={`${href}?player=${encodeURIComponent(x.jersey)}`} title={x.name || undefined} {...seg(x === p)}>#{x.jersey}</Link>)}
        </nav>
      </div>
      <PlaylistPlayer key={p?.jersey ?? "all"} filters names={!p} tags={tags} isCoach={false}
        items={list.map((e) => ({ id: e.id, note: null, events: { ...e, games: { ...e.games, opponent: gameAgainst(e.games, us) } } }))} />
    </div>
  );
}
