import type { Still } from "@/lib/stills";
import Thumb from "./Thumb";

export type GameInfo = {
  id: string; game_date: string; opponent: string; other_team?: string | null; location: string | null; kind: string;
  our_score: number | null; opp_score: number | null; film_status: string;
};

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The same score told from the scouted team's side: "Lost 28-53". */
export function theirResult(g: Pick<GameInfo, "our_score" | "opp_score">) {
  if (g.our_score == null || g.opp_score == null) return null;
  const d = g.opp_score - g.our_score;
  return `${d > 0 ? "Won" : d < 0 ? "Lost" : "Tied"} ${g.opp_score}-${g.our_score}`;
}

export const CARD = "card group relative flex h-full flex-col overflow-hidden !p-0 card-link focus-within:border-accent";
/** The link covers the whole card. */
export const COVER = "after:absolute after:inset-0 focus-visible:outline-none";

export function Picture({ still, empty, children }: { still?: Still; empty: string; children?: React.ReactNode }) {
  return (
    <span className="relative block">
      {still ? <Thumb event={still.event} url={still.url} className="w-full rounded-none" />
        : <span className="flex aspect-video items-center justify-center bg-gradient-to-br from-white/[0.07] to-transparent px-3 pb-5 text-center text-[13px] text-white/60">{empty}</span>}
      <span className="absolute inset-0 bg-gradient-to-t from-panel via-panel/10 to-transparent" aria-hidden="true" />
      {children}
    </span>
  );
}
