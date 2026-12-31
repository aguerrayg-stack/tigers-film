import Link from "next/link";
import { saveScore } from "@/app/actions";
import { fmtDate } from "@/lib/season";
import type { Still } from "@/lib/stills";
import Thumb from "./Thumb";

export type GameInfo = {
  id: string; game_date: string; opponent: string; other_team?: string | null; location: string | null; kind: string;
  our_score: number | null; opp_score: number | null; film_status: string;
};

/** Columns of game cards with pictures. */
export const GAME_CARDS = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4";

const FILM_LABEL: Record<string, string> = { waiting: "Waiting for your Mac", processing: "Your Mac is working", error: "Film error" };
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const gameName = (g: { kind: string; location: string | null; opponent: string }) =>
  g.kind === "scouting" ? g.opponent : `${g.location === "away" ? "at" : "vs"} ${g.opponent}`;

/** "W 44-42" for our game, and which color it wears. Null without a final score. */
export function resultOf(g: Pick<GameInfo, "our_score" | "opp_score">) {
  if (g.our_score == null || g.opp_score == null) return null;
  const d = g.our_score - g.opp_score;
  return { text: `${d > 0 ? "W" : d < 0 ? "L" : "T"} ${g.our_score}-${g.opp_score}`, color: d > 0 ? "text-win" : d < 0 ? "text-loss" : "" };
}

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

/** One of our games: a picture from the film, the score, and what's on it. */
export default function GameCard({ g, clips, toCheck, still }: { g: GameInfo; clips: number; toCheck: number; still?: Still }) {
  const r = resultOf(g), film = FILM_LABEL[g.film_status];
  return (
    <div className={CARD}>
      <Picture still={still} empty={film ?? "No clips yet"}>
        <span className={`absolute bottom-1 left-3.5 display ${r ? `text-3xl sm:text-4xl ${r.color}` : "text-xl text-white/60"}`}>{r?.text ?? "No score"}</span>
      </Picture>
      <div className="px-3.5 pt-1.5 pb-3">
        <Link href={`/games/${g.id}`} className={`block leading-snug font-condensed font-bold text-lg sm:text-xl group-hover:text-accent ${COVER}`}>{gameName(g)}</Link>
        <p className="flex flex-wrap justify-between gap-x-2 text-[13px] text-white/60">
          <span className="truncate">{fmtDate(g.game_date)}{g.kind === "scrimmage" ? ", scrimmage" : ""}</span>
          {toCheck > 0 ? <span className="shrink-0 text-amber-300">{toCheck} to check</span> : <span className="shrink-0">{film ?? count(clips, "clip")}</span>}
        </p>
      </div>
    </div>
  );
}

/** A game with nothing to watch yet, on a short card. `score` is what the film's scoreboard last showed, to save the coach typing it. */
export function SmallGameCard({ g, askScore = false, upcoming = false, score }: {
  g: GameInfo; /** Show boxes for a missing final score. */ askScore?: boolean; upcoming?: boolean; score?: { us: number; opp: number };
}) {
  const r = resultOf(g);
  return (
    <div className={`${CARD} px-3.5! py-2.5!`}>
      <Link href={`/games/${g.id}`} className={`block truncate text-[15px] font-semibold group-hover:text-accent ${COVER}`}>{gameName(g)}</Link>
      <p className="flex flex-wrap justify-between gap-x-2 text-[13px] text-white/60">
        <span>{fmtDate(g.game_date)}</span>
        {!askScore && <span className={`tabular-nums ${r?.color ?? ""}`}>{upcoming ? "" : r?.text ?? "No score"}</span>}
      </p>
      {askScore && (
        <form action={saveScore} className="relative z-10 mt-2 flex items-center gap-1.5">
          <input type="hidden" name="id" value={g.id} />
          <input name="our_score" aria-label="Our score" placeholder="Us" inputMode="numeric" pattern="\d{1,3}" required defaultValue={g.our_score ?? score?.us} className="input min-w-0 flex-1 px-2 py-1 text-center" />
          <input name="opp_score" aria-label="Their score" placeholder="Them" inputMode="numeric" pattern="\d{1,3}" required defaultValue={g.opp_score ?? score?.opp} className="input min-w-0 flex-1 px-2 py-1 text-center" />
          <button className="btn-ghost py-1">Save</button>
        </form>
      )}
    </div>
  );
}
