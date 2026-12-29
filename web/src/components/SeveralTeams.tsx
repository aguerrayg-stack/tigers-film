import Link from "next/link";
import { makes, type ScoutedTeam } from "@/lib/baskets";

/** One link to several scouted teams: each team's report and clips, a tap apart. */
export default function SeveralTeams({ teams }: { teams: { code: string; team: ScoutedTeam; hasReport: boolean }[] }) {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Scouting</h1>
      <ul className="grid gap-4 md:grid-cols-2">
        {teams.map(({ code, team: t, hasReport }) => (
          <li key={code} className="rounded-2xl bg-panel p-5">
            <h2 className="text-xl font-bold"><Link href={`/s/${code}`} className="hover:text-accent">{t.name}</Link></h2>
            <p className="mt-0.5 muted">{t.games.length} game{t.games.length === 1 ? "" : "s"} on film, {makes(t.baskets).points} points, {t.players.length} scorers</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {hasReport && <Link href={`/s/${code}?view=report`} className="btn" aria-label={`${t.name} scouting report`}>Scouting report</Link>}
              <Link href={`/s/${code}?view=all`} className={hasReport ? "btn-ghost" : "btn"} aria-label={`Watch ${t.name}'s clips`}>Watch clips</Link>
              <Link href={`/s/${code}`} className="btn-ghost" aria-label={`${t.name}'s players`}>Players</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
