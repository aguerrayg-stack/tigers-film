import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import { createPlaylist } from "../actions";

export const metadata = { title: "Playlists" };

export default async function Playlists() {
  const { supabase, team, role } = await getSession();
  if (!team) return null;
  const { data } = await supabase.from("playlists")
    .select("id, name, description, created_at, playlist_items(count)")
    .eq("team_id", team.id).order("created_at", { ascending: false });
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div>
        <h1 className="mb-4 text-2xl font-bold">Playlists</h1>
        <ul className="space-y-2">
          {data?.map((p) => (
            <li key={p.id}>
              <Link href={`/playlists/${p.id}`} className="card flex items-center gap-3 hover:border-accent">
                <span className="font-semibold">{p.name}</span>
                <span className="muted truncate">{p.description}</span>
                <span className="ml-auto text-xs text-white/60">{(p.playlist_items as unknown as { count: number }[])[0]?.count ?? 0} clips</span>
              </Link>
            </li>
          ))}
          {!data?.length && <li className="card muted">No playlists yet.</li>}
        </ul>
      </div>
      {role === "coach" && (
        <form action={createPlaylist} className="card h-fit space-y-3">
          <h2 className="font-semibold">New playlist</h2>
          <input name="name" className="input" placeholder="Transition defense" required />
          <textarea name="description" className="input" rows={2} placeholder="What to watch for" />
          <button className="btn">Create</button>
        </form>
      )}
    </div>
  );
}
