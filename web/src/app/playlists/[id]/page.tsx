import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { isFreeThrow } from "@/lib/baskets";
import { loadClipTags } from "@/lib/clipTags";
import type { ClipEvent } from "@/lib/types";
import PlaylistPlayer from "@/components/PlaylistPlayer";

export default async function PlaylistPage({ params }: PageProps<"/playlists/[id]">) {
  const { id } = await params;
  const { supabase, role } = await getSession();
  const { data: pl } = await supabase.from("playlists").select("id, name, description").eq("id", id).maybeSingle();
  if (!pl) notFound();
  const { data: items } = await supabase.from("playlist_items")
    .select("id, position, note, events(*, games(opponent, game_date, film_source, film_url))")
    .eq("playlist_id", id).order("position");
  type Row = { id: string; note: string | null; events: ClipEvent & { games: { opponent: string; game_date: string; film_source: string | null; film_url: string | null } } };
  const rows = ((items ?? []) as unknown as Row[]).filter((r) => !isFreeThrow(r.events));
  const tags = await loadClipTags(supabase, rows.map((r) => r.events.game_id));
  return (
    <div data-wide className="space-y-3 pt-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link href="/playlists" aria-label="Back to playlists" className="text-2xl leading-none text-white/50 hover:text-accent">‹</Link>
        <h1 className="text-2xl font-bold">{pl.name}</h1>
        {pl.description && <p className="muted">{pl.description}</p>}
      </div>
      <PlaylistPlayer items={rows} tags={tags} isCoach={role === "coach"} />
    </div>
  );
}
