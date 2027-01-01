import Link from "next/link";
import { makes, type PlayerBaskets } from "@/lib/baskets";
import { oncePerFoul } from "@/lib/fouls";

/** A player card that opens their playlist: who they are, what they score and how. Orange numbers are ours, white ones a team we scout. */
export default function PlayerCard({ p, href, ppg, note, assists, split }: {
  p: PlayerBaskets; /** Another team's player. */ href?: string; /** Points a game, from the box scores. */ ppg?: number; /** How they score, in a few words. */ note?: string; /** Show assists: somebody on the team has one marked, so a 0 is a real 0. */ assists: boolean;
  /** Points in each game, when the numbers add up several. */ split?: { id: string; label: string; points: number }[];
}) {
  const m = makes(p.baskets), scout = !!href, clips = oncePerFoul(p.baskets, (e) => e).clips.length;
  const cells: [string, number, string][] = [[split ? "TOTAL" : "PTS", m.points, "points on film"], ["2PT", m.twos, "two-pointers made"], ["3PT", m.threes, "three-pointers made"], ...(assists ? [["AST", p.assists, "assists"] as [string, number, string]] : [])];
  return (
    <Link href={href ?? `/playlists/players/${encodeURIComponent(p.jersey)}`}
      className="card group flex h-full flex-col overflow-hidden !p-0 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
      <span className={`relative flex items-center gap-2 px-3 sm:gap-3 pt-3 pb-2.5 sm:px-4 bg-gradient-to-r from-white/[0.08] to-transparent`}>
        <span className={`display text-5xl leading-none sm:text-6xl ${scout ? "" : "text-accent"}`}>{p.jersey}</span>
        <span className="line-clamp-2 min-w-0 flex-1 break-words leading-tight font-condensed font-bold text-base sm:text-xl">{p.name || `Number ${p.jersey}`}</span>
      </span>
      <span className="flex flex-1 flex-col px-3.5 pt-2.5 pb-3 sm:px-4">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[13px] text-white/60">{ppg != null && <b className="text-white/90">{ppg.toFixed(1)} a game, </b>}{clips} clip{clips === 1 ? "" : "s"}, {p.games} game{p.games === 1 ? "" : "s"}{m.fts > 0 && `, ${m.fts} FT`}</span>
          <svg viewBox="0 0 24 24" className="-mr-1 h-5 w-5 shrink-0 text-white/40 transition group-hover:text-accent" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
        </span>
        <span className={`mt-2 grid gap-1 text-center sm:gap-1.5 ${assists ? "grid-cols-4" : "grid-cols-3"}`}>
          {cells.map(([label, n, name]) => (
            <span key={label} title={`${n} ${name}`} className={`rounded-lg py-1 ${name === "points on film" ? "bg-accent/20" : "bg-white/[0.05]"}`}><b className={`display block text-2xl leading-tight ${n ? "" : "text-white/35"}`}>{n}</b><span className="block text-[11px] text-white/55">{label}</span></span>
          ))}
        </span>
        {split && (
          <span className="mt-2 flex flex-col gap-0.5 text-[13px] text-white/80">
            {split.map((g) => <span key={g.id} className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate">{g.label}</span><span className="shrink-0"><b className="text-white">{g.points}</b> pts</span></span>)}
          </span>
        )}
        <span className="mt-2 line-clamp-2 text-[13px] text-white/80">{note || <span className="text-white/40">No play types yet</span>}</span>
      </span>
    </Link>
  );
}
