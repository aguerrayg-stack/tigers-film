import Link from "next/link";
import { makes, type ScoutedTeam } from "@/lib/baskets";
import { oncePerFoul } from "@/lib/fouls";
import { fmtDate } from "@/lib/season";
import type { Still } from "@/lib/stills";
import { CARD, count, COVER, Picture } from "./GameCard";

/** One link to several scouted teams: a card with a picture for each, like the Scouting tab. The card opens their players; the buttons go straight to the report and clips. */
export default function SeveralTeams({ teams }: { teams: { code: string; team: ScoutedTeam; hasReport: boolean; still?: Still }[] }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold">Scouting</h1>
        <p className="muted">Pick a team to see their players.</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {teams.map(({ code, team: t, hasReport, still }) => (
          <li key={code}>
            <div className={`${CARD} hover:!border-sky-300/60`}>
              <Picture still={still} empty="No clips yet">
                <span className="absolute bottom-1 left-4 text-2xl font-extrabold tabular-nums text-sky-200 sm:text-3xl">{makes(t.baskets).points} points</span>
              </Picture>
              <div className="flex flex-1 flex-col px-4 pt-2 pb-4">
                <Link href={`/s/${code}`} className={`block text-xl leading-snug font-bold group-hover:text-sky-200 ${COVER}`}>{t.name}</Link>
                <p className="flex flex-wrap justify-between gap-x-2 text-sm text-white/60">
                  <span>{t.games.length > 1 ? `${t.games.length} games on film` : fmtDate(t.baskets[0].games.game_date)}</span>
                  <span>{count(t.players.length, "player")}, {count(oncePerFoul(t.baskets, (e) => e).clips.length, "clip")}</span>
                </p>
                <div className="relative z-10 mt-3 flex flex-wrap gap-2">
                  {hasReport && <Link href={`/s/${code}?view=report`} className="btn" aria-label={`${t.name} scouting report`}>Scouting report</Link>}
                  <Link href={`/s/${code}?view=all`} className={hasReport ? "btn-ghost" : "btn"} aria-label={`Watch ${t.name}'s clips`}>Watch clips</Link>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
