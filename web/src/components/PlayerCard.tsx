import Link from "next/link";
import { makes, type PlayerBaskets } from "@/lib/baskets";

/** A player card that opens their playlist: who they are, what they score and how. Orange is ours, blue is a team we scout. */
export default function PlayerCard({ p, href, ppg, note }: {
  p: PlayerBaskets; /** Another team's player. */ href?: string; /** Points a game, from the box scores. */ ppg?: number; /** How they score, in a few words. */ note?: string;
}) {
  const m = makes(p.baskets), scout = !!href;
  const cells = [["Twos", m.twos], ["Threes", m.threes], ["Fouled", m.fts]] as const;
  const look = "card group flex h-full flex-col overflow-hidden !p-0 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";
  const body = (
    <>
      <span className={`relative flex items-end gap-3 px-3.5 pt-3 pb-2.5 sm:px-4 ${scout ? "bg-gradient-to-br from-sky-400/25 to-sky-400/5" : "bg-gradient-to-br from-accent/35 to-accent/5"}`}>
        <span className={`text-5xl leading-none font-black tracking-tighter tabular-nums ${scout ? "text-sky-200" : "text-accent"}`}>{p.jersey}</span>
        <span className="ml-auto text-right">
          <span className="block text-2xl leading-none font-bold tabular-nums">{ppg != null ? ppg.toFixed(1) : m.points}</span>
          <span className="block text-xs whitespace-nowrap text-white/65">{ppg != null ? "points a game" : "points on film"}</span>
        </span>
      </span>
      <span className="flex flex-1 flex-col px-3.5 pt-2.5 pb-3 sm:px-4">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{p.name || `Number ${p.jersey}`}</span>
          {p.clips.length > 0 && <svg viewBox="0 0 24 24" className="-mr-1 h-5 w-5 shrink-0 text-white/40 transition group-hover:text-accent" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>}
        </span>
        <span className="text-[13px] text-white/60">{p.clips.length ? `${p.clips.length} clip${p.clips.length === 1 ? "" : "s"}, ${p.games} game${p.games === 1 ? "" : "s"}` : "Free throws only, no clips"}</span>
        <span className="mt-2 grid grid-cols-3 gap-1.5 text-center">
          {cells.map(([label, n]) => (
            <span key={label} className="rounded-lg bg-white/[0.05] py-1"><b className={`block text-base leading-tight tabular-nums ${n ? "" : "text-white/35"}`}>{n}</b><span className="block text-[11px] text-white/55">{label}</span></span>
          ))}
        </span>
        <span className="mt-2 block truncate text-[13px] text-white/80">{note || <span className="text-white/40">No play types yet</span>}</span>
      </span>
    </>
  );
  // Nothing to open for a player who only made free throws.
  if (!p.clips.length) return <div className={look}>{body}</div>;
  return <Link href={href ?? `/playlists/players/${encodeURIComponent(p.jersey)}`} className={look}>{body}</Link>;
}
