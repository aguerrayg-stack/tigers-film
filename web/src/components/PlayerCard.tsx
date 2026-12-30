import Link from "next/link";
import { makes, type PlayerBaskets } from "@/lib/baskets";
import { oncePerFoul } from "@/lib/fouls";

/** A player card that opens their playlist: who they are, what they score and how. Orange is ours, blue is a team we scout. */
export default function PlayerCard({ p, href, ppg, note, assists }: {
  p: PlayerBaskets; /** Another team's player. */ href?: string; /** Points a game, from the box scores. */ ppg?: number; /** How they score, in a few words. */ note?: string; /** Show assists: somebody on the team has one marked, so a 0 is a real 0. */ assists: boolean;
}) {
  const m = makes(p.baskets), scout = !!href, clips = oncePerFoul(p.baskets, (e) => e).clips.length;
  const cells: [string, number, string][] = [["PTS", m.points, "points on film"], ["2PT", m.twos, "two-pointers made"], ["3PT", m.threes, "three-pointers made"], ...(assists ? [["AST", p.assists, "assists"] as [string, number, string]] : [])];
  return (
    <Link href={href ?? `/playlists/players/${encodeURIComponent(p.jersey)}`}
      className="card group flex h-full flex-col overflow-hidden !p-0 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
      <span className={`relative flex items-center gap-2 px-3 sm:gap-3 pt-3 pb-2.5 sm:px-4 ${scout ? "bg-gradient-to-br from-sky-400/25 to-sky-400/5" : "bg-gradient-to-br from-accent/35 to-accent/5"}`}>
        <span className={`text-4xl leading-none sm:text-5xl font-black tracking-tighter tabular-nums ${scout ? "text-sky-200" : "text-accent"}`}>{p.jersey}</span>
        <span className="line-clamp-2 min-w-0 flex-1 text-sm break-words leading-tight font-bold sm:text-base">{p.name || `Number ${p.jersey}`}</span>
      </span>
      <span className="flex flex-1 flex-col px-3.5 pt-2.5 pb-3 sm:px-4">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[13px] text-white/60">{ppg != null && <b className="text-white/90">{ppg.toFixed(1)} a game, </b>}{clips} clip{clips === 1 ? "" : "s"}, {p.games} game{p.games === 1 ? "" : "s"}{m.fts > 0 && `, ${m.fts} FT`}</span>
          <svg viewBox="0 0 24 24" className="-mr-1 h-5 w-5 shrink-0 text-white/40 transition group-hover:text-accent" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
        </span>
        <span className={`mt-2 grid gap-1 text-center sm:gap-1.5 ${assists ? "grid-cols-4" : "grid-cols-3"}`}>
          {cells.map(([label, n, name]) => (
            <span key={label} title={`${n} ${name}`} className={`rounded-lg py-1 ${label === "PTS" ? (scout ? "bg-sky-400/15" : "bg-accent/15") : "bg-white/[0.05]"}`}><b className={`block text-lg leading-tight tabular-nums ${n ? "" : "text-white/35"}`}>{n}</b><span className="block text-[11px] text-white/55">{label}</span></span>
          ))}
        </span>
        <span className="mt-2 block truncate text-[13px] text-white/80">{note || <span className="text-white/40">No play types yet</span>}</span>
      </span>
    </Link>
  );
}
