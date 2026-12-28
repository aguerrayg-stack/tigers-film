import { playOf } from "./scorers";
import { matchTally, type TallyEventRow, type TallyMatch } from "./tallyMatch";
import type { ClipEvent } from "./types";

export type ScorerMatch = TallyMatch & {
  side: "us" | "opp";
  /** Where the scorer came from. */
  by: "tally" | "scoreboard" | "both" | "film" | "hudl";
};

/**
 * A basket from Hudl's play list, where people wrote down the scorer. When the Tally's running score
 * leads to someone else, one of the two is wrong and the coach decides.
 */
function fromHudl(e: ClipEvent, side: "us" | "opp", hudl: string, t: TallyMatch | undefined): ScorerMatch {
  const known = t?.confident ? t : null;
  if (t?.jersey && t.jersey !== hudl) {
    return { ...t, side, by: "tally", confident: false, why: `Hudl says #${hudl}${e.extra?.hudl_name ? ` ${e.extra.hudl_name}` : ""}. Check the clip.` };
  }
  return {
    eventId: e.id, side, jersey: hudl, name: t?.name ?? e.extra?.hudl_name ?? null, by: known?.jersey ? "tally" : "hudl",
    play: known?.play ?? playOf(e), confident: true, basketAt: null, spot: known?.spot ?? null, why: known?.jersey ? "Hudl has the same player." : "",
  };
}

/**
 * Who made each basket, from the sources that know: the Tiger Tally's tap order, the
 * scoreboard's PLYR panel in gyms that have one, and the jersey number read off the film. When both name someone and they differ,
 * the coach decides. A Tally that tracked the opponent as a team still says what kind of
 * basket it was, so the scoreboard's jersey number is combined with that. The film only
 * speaks up when the other two don't name anyone, and only fills in opponents by itself:
 * on our own baskets its clear reads have been wrong too often.
 */
export function matchScorers(events: ClipEvent[], plays: TallyEventRow[]): ScorerMatch[] {
  const tally = new Map([...matchTally(events, plays, "us"), ...matchTally(events, plays, "opp")].map((m) => [m.eventId, m]));
  const out: ScorerMatch[] = [];
  for (const e of events) {
    if (e.source !== "auto" || !e.side || e.extra?.rejected) continue;
    const side = e.side;
    const t = tally.get(e.id);
    const hudl = e.extra?.hudl_jersey;
    if (hudl) {
      out.push(fromHudl(e, side, hudl, t));
      continue;
    }
    const board = e.extra?.board_jersey ?? null;
    if (!board) {
      const film = e.extra?.film_jersey;
      if (film && !t?.jersey) {
        const known = t?.confident ? t : null;
        const play = known?.play ?? playOf(e);
        const sure = !!e.extra?.film_sure && side === "opp" && !play.startsWith("ft");
        out.push({
          eventId: e.id, side, jersey: film, name: null, by: "film", play, confident: sure,
          basketAt: known?.basketAt ?? null, spot: known?.spot ?? null,
          why: sure ? "The jersey was clear on film." : "Best guess from the film. Check the clip.",
        });
      } else if (t && (side === "us" || t.jersey)) out.push({ ...t, side, by: "tally" });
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
