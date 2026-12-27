import Link from "next/link";
import type { PlayerBaskets } from "@/lib/baskets";

/** A player's playlist: every basket of theirs on film, one tap away. */
export default function PlayerCard({ p }: { p: PlayerBaskets }) {
  return (
    <Link href={`/playlists/players/${encodeURIComponent(p.jersey)}`} className="card group flex items-center gap-3 p-3">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent/15 text-xl font-bold text-accent tabular-nums">{p.jersey}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{p.name || `#${p.jersey}`}</span>
        <span className="block text-[13px] text-white/60">{p.baskets.length} basket{p.baskets.length === 1 ? "" : "s"}, {p.games} game{p.games === 1 ? "" : "s"}</span>
      </span>
      <svg viewBox="0 0 24 24" className="-mr-1 h-6 w-6 shrink-0 text-white/40 transition group-hover:text-accent" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
    </Link>
  );
}
