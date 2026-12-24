import { playOf } from "./scorers";
import { matchTally, type TallyEventRow, type TallyMatch } from "./tallyMatch";
import type { ClipEvent } from "./types";

export type ScorerMatch = TallyMatch & {
  side: "us" | "opp";
  /** Where the scorer came from. */
  by: "tally" | "scoreboard" | "both";
};

/**
 * Who made each basket, from the two sources that know: the Tiger Tally's tap order, and the
 * scoreboard's PLYR panel in gyms that have one. When both name someone and they differ,
 * the coach decides. A Tally that tracked the opponent as a team still says what kind of
 * basket it was, so the scoreboard's jersey number is combined with that.
 */
export function matchScorers(events: ClipEvent[], plays: TallyEventRow[]): ScorerMatch[] {
  const tally = new Map([...matchTally(events, plays, "us"), ...matchTally(events, plays, "opp")].map((m) => [m.eventId, m]));
  const out: ScorerMatch[] = [];
  for (const e of events) {
    if (e.source !== "auto" || !e.side || e.extra?.rejected) continue;
    const side = e.side;
    const t = tally.get(e.id);
    const board = e.extra?.board_jersey ?? null;
    if (!board) {
      if (t && (side === "us" || t.jersey)) out.push({ ...t, side, by: "tally" });
      continue;
    }
    if (t?.jersey && t.jersey !== board) {
      out.push({ ...t, side, by: "tally", confident: false,
        why: `The scoreboard showed #${board} for this basket. Check the clip.` });
      continue;
    }
    const sure = !!e.extra?.board_sure;
    const known = t?.confident ? t : null;
    out.push({
      eventId: e.id, side, jersey: board, name: t?.name ?? null,
      by: t?.jersey ? "both" : "scoreboard",
      play: known?.play ?? playOf(e),
      confident: sure || !!(t?.jersey && t.confident),
      basketAt: known?.basketAt ?? null, spot: known?.spot ?? null,
      why: t?.jersey ? "The scoreboard shows the same player." : sure ? "" : "Worked out from the player's points on the scoreboard.",
    });
  }
  return out;
}
