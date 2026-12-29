import { matchTally, type TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

/** Who made the pass on a basket, or "none" when the coach looked and nobody did. */
export type Assist = { jersey: string; label: string } | "none";

/** The Tally's assist tap comes at most this many seconds after the basket. */
const ASSIST_S = 6;

/** The passer on this basket, or null when there wasn't one or nobody has said yet. */
export function passer(e: Pick<ClipEvent, "extra">) {
  const a = e.extra?.assist;
  return a && a !== "none" ? a : null;
}

/** "Assist #5 Pep", or nothing. */
export const assistText = (e: Pick<ClipEvent, "extra">) => {
  const a = passer(e);
  return a ? `Assist ${a.label}` : "";
};

/** Jersey numbers the Tally credits with the assist, by event id. */
export function assistsFromTally(events: ClipEvent[], plays: TallyEventRow[]) {
  const out = new Map<string, string>();
  if (!plays.some((p) => p.type === "ast")) return out;
  const log = [...plays].sort((a, b) => a.seq - b.seq);
  for (const m of [...matchTally(events, plays, "us"), ...matchTally(events, plays, "opp")]) {
    const at = m.tallyId ? log.findIndex((p) => p.source_id === m.tallyId) : -1;
    if (at < 0 || log[at].type === "ftMake") continue;
    const main = log[at];
    const ast = log.slice(at + 1, at + 3).find((q) => q.type === "ast" && q.side === main.side && q.jersey && q.jersey !== main.jersey
      && main.tapped_at && q.tapped_at && Date.parse(q.tapped_at) - Date.parse(main.tapped_at) <= ASSIST_S * 1000);
    if (ast?.jersey) out.set(m.eventId, ast.jersey);
  }
  return out;
}
