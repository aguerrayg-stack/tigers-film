import { matchTally, type TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

/** How a basket happened. A basket can have several (a transition three off a turnover). */
export type PlayTag =
  | "transition" | "off_turnover" | "putback" | "second_chance" | "catch_shoot" | "isolation"
  | "drive_right" | "drive_left" | "broken_play";

export const PLAY_TAGS: { tag: PlayTag; label: string; short: string; key: string; /** Only offered on these point values. */ points?: number[] }[] = [
  { tag: "transition", label: "Transition", short: "Trans", key: "t" },
  { tag: "off_turnover", label: "Off turnover", short: "Off TO", key: "o" },
  { tag: "putback", label: "Putback", short: "Putback", key: "p" },
  { tag: "second_chance", label: "2nd chance", short: "2nd ch", key: "s" },
  { tag: "catch_shoot", label: "Catch & shoot 3", short: "C&S 3", key: "c", points: [3] },
  { tag: "isolation", label: "Isolation", short: "Iso", key: "i" },
  { tag: "drive_left", label: "Drove left", short: "Left", key: "l" },
  { tag: "drive_right", label: "Drove right", short: "Right", key: "r" },
  { tag: "broken_play", label: "Broken play", short: "Broken", key: "b" },
];
export const TAG_INFO = Object.fromEntries(PLAY_TAGS.map((t) => [t.tag, t])) as Record<PlayTag, (typeof PLAY_TAGS)[number]>;

/** Tags that can't both be true of one basket: turning one on turns the other off. */
export const EXCLUSIVE: Partial<Record<PlayTag, PlayTag>> = {
  drive_left: "drive_right", drive_right: "drive_left", putback: "second_chance", second_chance: "putback",
};

/** A row of event_tags. value 'no' means the coach took off a tag the Tally suggested. */
export type TagRow = { event_id: string; tag: string; value: string | null; source: string };
/** A tag on a basket and who says so. */
export type Tagged = { tag: PlayTag; by: "coach" | "tally" };

/** Ball won and scored within this many seconds of game clock counts as transition. */
const TRANSITION_S = 8;
const PUTBACK_S = 4;
const ASSIST_S = 6;
const FG_MAKE = new Set(["rimMake", "midMake", "threeMake"]);
const MISS = new Set(["rimMiss", "midMiss", "threeMiss", "ftMiss"]);

const tallyTags = (p: TallyEventRow) => p.extra?.tags ?? [];

/** Seconds between two plays: the Tally game clock, or the tap times when the clock was stopped. */
function secondsBetween(from: TallyEventRow, to: TallyEventRow): number | null {
  if (from.clock_s != null && to.clock_s != null && from.period === to.period && from.clock_s > to.clock_s) return from.clock_s - to.clock_s;
  if (from.tapped_at && to.tapped_at) return (Date.parse(to.tapped_at) - Date.parse(from.tapped_at)) / 1000;
  return null;
}

/**
 * Play types the Tally's play-by-play already proves for one scoring play: walk back to how the
 * team got the ball. Stops with nothing when the log doesn't add up (a play the manager missed).
 */
export function tagsFromTally(sourceId: string, plays: TallyEventRow[]): PlayTag[] {
  const log = [...plays].sort((a, b) => a.seq - b.seq);
  const at = log.findIndex((p) => p.source_id === sourceId);
  if (at < 0) return [];
  const main = log[at];
  const isFg = FG_MAKE.has(main.type);
  const out = new Set<PlayTag>();

  let start: { how: "turnover" | "rebound" | "made"; play: TallyEventRow; live: boolean } | null = null;
  let oreb: TallyEventRow | null = null;
  walk: for (let i = at - 1; i >= 0; i--) {
    const q = log[i];
    if (q.period !== main.period) break;
    const mine = q.side === main.side;
    switch (true) {
      case mine && q.type === "oreb": oreb ??= q; break;
      case mine && MISS.has(q.type): break;
      case mine && q.type === "ftMake" && !isFg: break;
      case mine && q.type === "stl": start = { how: "turnover", play: q, live: true }; break walk;
      case mine && q.type === "dreb": start = { how: "rebound", play: q, live: true }; break walk;
      case !mine && q.type === "to": start = { how: "turnover", play: q, live: tallyTags(q).includes("liveBall") }; break walk;
      case !mine && MISS.has(q.type): start = { how: "rebound", play: q, live: true }; break walk;
      case !mine && (FG_MAKE.has(q.type) || q.type === "ftMake"): start = { how: "made", play: q, live: false }; break walk;
      case ["pf", "ast", "blk"].includes(q.type): break;
      default: break walk; // the ball changed hands without a play that says how
    }
  }

  if (start?.how === "turnover") out.add("off_turnover");
  if (isFg && start?.live && !oreb) {
    const s = secondsBetween(start.play, main);
    if (s != null && s >= 0 && s <= TRANSITION_S) out.add("transition");
  }
  if (isFg && tallyTags(main).includes("putback")) out.add("putback");
  else if (oreb) {
    const s = secondsBetween(oreb, main);
    const own = !oreb.jersey || !main.jersey || oreb.jersey === main.jersey;
    out.add(main.type === "rimMake" && own && s != null && s <= PUTBACK_S ? "putback" : "second_chance");
  }
  // An assisted three is nearly always a catch-and-shoot.
  if (main.type === "threeMake" && log.slice(at + 1, at + 3).some((q) => {
    const s = secondsBetween(main, q);
    return q.type === "ast" && q.side === main.side && s != null && s <= ASSIST_S;
  })) out.add("catch_shoot");
  return [...out];
}

/** Baskets that count: not thrown out, with a team and points. */
export const isBasket = (e: ClipEvent) => !e.extra?.rejected && !!e.side && (e.points ?? 0) > 0;

/** Every basket's tags: what the coach tapped, plus what the Tally proves unless the coach took it off. */
export function tagsByEvent(events: ClipEvent[], plays: TallyEventRow[], rows: TagRow[]) {
  // Matched on the running score, so this works for a side the Tally tracked as a team too.
  const tallyId = new Map([...matchTally(events, plays, "us"), ...matchTally(events, plays, "opp")].map((m) => [m.eventId, m.tallyId]));
  const out = new Map<string, Tagged[]>();
  for (const e of events) {
    if (!isBasket(e)) continue;
    const mine = rows.filter((r) => r.event_id === e.id);
    const said = new Map(mine.map((r) => [r.tag, r.value !== "no"]));
    const id = tallyId.get(e.id);
    const auto = id ? tagsFromTally(id, plays) : [];
    const tags: Tagged[] = [];
    for (const { tag } of PLAY_TAGS) {
      if (said.get(tag)) tags.push({ tag, by: "coach" });
      else if (!said.has(tag) && auto.includes(tag)) tags.push({ tag, by: "tally" });
    }
    out.set(e.id, tags);
  }
  return out;
}

/** What the Play types page groups by: each tag, plus the mixes the staff asks about. */
export type PlayGroup = PlayTag | "transition_3" | "none";
export const GROUPS: { key: PlayGroup; label: string }[] = [
  { key: "transition", label: "Transition" }, { key: "transition_3", label: "Transition 3s" },
  { key: "off_turnover", label: "Off turnovers" }, { key: "putback", label: "Putbacks" },
  { key: "second_chance", label: "2nd chance" }, { key: "catch_shoot", label: "Catch & shoot 3s" },
  { key: "isolation", label: "Isolation" }, { key: "drive_left", label: "Drove left" },
  { key: "drive_right", label: "Drove right" }, { key: "broken_play", label: "Broken plays" },
  { key: "none", label: "No play type yet" },
];

export function inGroup(group: PlayGroup, e: ClipEvent, tags: Tagged[]) {
  if (group === "none") return !tags.length;
  const has = (t: PlayTag) => tags.some((x) => x.tag === t);
  // A 3-point and-one is still a two plus a free throw.
  if (group === "transition_3") return has("transition") && e.points === 3 && e.extra?.play !== "and_one";
  return has(group);
}
