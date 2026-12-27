import Link from "next/link";
import { saveScore } from "@/app/actions";
import { fmtDate } from "@/lib/season";

export type GameRowData = {
  id: string; game_date: string; opponent: string; other_team?: string | null; location: string | null; kind: string;
  our_score: number | null; opp_score: number | null; film_status: string;
};

const FILM_LABEL: Record<string, string> = { waiting: "Waiting for your Mac", processing: "Your Mac is working", error: "Film error" };

export const gameName = (g: { kind: string; location: string | null; opponent: string }) =>
  g.kind === "scouting" ? g.opponent : `${g.location === "away" ? "at" : "vs"} ${g.opponent}`;

/** One game on one line. `score` is what the film's scoreboard last showed, to save the coach typing it. */
export default function GameRow({ g, clips, toCheck, isCoach, upcoming = false, askScore = false, score }: {
  g: GameRowData; clips: number; toCheck: number; isCoach: boolean; upcoming?: boolean; /** Show boxes for a missing final score. */ askScore?: boolean;
  score?: { us: number; opp: number };
}) {
  const scouting = g.kind === "scouting";
  const has = g.our_score != null && g.opp_score != null;
  const wl = !has || scouting ? "" : g.our_score! > g.opp_score! ? "W" : g.our_score! < g.opp_score! ? "L" : "T";
  const film = FILM_LABEL[g.film_status] ?? (clips ? `${clips} clips` : "No film");
  const form = askScore && isCoach && !has && !upcoming && !scouting;
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-sm hover:bg-white/[0.03]">
      <span className="w-24 shrink-0 text-white/60">{fmtDate(g.game_date)}</span>
      {/* The link covers the whole row; the score boxes sit above it. */}
      <Link href={`/games/${g.id}`} className="min-w-0 flex-1 truncate text-base font-semibold after:absolute after:inset-0 hover:text-accent sm:w-60 sm:flex-none">
        {gameName(g)}
      </Link>
      {form ? (
        <form action={saveScore} className="relative z-10 flex basis-full items-center gap-1.5 sm:basis-auto">
          <input type="hidden" name="id" value={g.id} />
          <input name="our_score" aria-label="Our score" placeholder="Us" inputMode="numeric" pattern="\d{1,3}" required defaultValue={g.our_score ?? score?.us} className="input w-14 px-2 py-1 text-center" />
          <input name="opp_score" aria-label="Their score" placeholder="Them" inputMode="numeric" pattern="\d{1,3}" required defaultValue={g.opp_score ?? score?.opp} className="input w-14 px-2 py-1 text-center" />
          <button className="btn-ghost py-1">Save</button>
        </form>
      ) : (
        <span className={`shrink-0 tabular-nums sm:w-28 ${wl === "W" ? "text-win" : wl === "L" ? "text-loss" : "text-white/60"}`}>
          {upcoming ? "Upcoming" : has ? (scouting ? `${g.opp_score}-${g.our_score}` : `${wl} ${g.our_score}-${g.opp_score}`) : scouting ? "" : "No score"}
        </span>
      )}
      <span className={`hidden sm:inline ${g.film_status === "error" ? "text-loss" : "text-white/60"}`}>{upcoming ? "" : film}</span>
      {g.kind === "scrimmage" && <span className="chip">Scrimmage</span>}
      {scouting && g.other_team && <span className="hidden text-white/60 md:inline">against {g.other_team}</span>}
      {toCheck > 0 && <span className="ml-auto text-amber-300">{toCheck} to check</span>}
    </li>
  );
}
