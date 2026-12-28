import { matchTally, type TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

/** How a basket happened. A basket can have several (a transition three off a turnover). */
type BuiltInTag =
  | "transition" | "off_turnover" | "second_chance" | "set" | "blob" | "slob" | "press_break"
  | "catch_shoot" | "ball_screen" | "cut" | "post_up"
  | "drive_left" | "drive_right" | "finish_left" | "finish_right" | "pull_up"
  | "vs_zone" | "vs_press"
  // No longer buttons, but saved on older clips.
  | "putback" | "pick_roll" | "pick_pop" | "handoff" | "drive_kick" | "off_screen"
  | "isolation" | "broken_play" | "crossover" | "spin" | "vs_man";
/** A tag the coach made up. Its name is stored in the tag itself, so it needs no table of its own. */
type CustomTag = `custom:${string}`;
export type PlayTag = BuiltInTag | CustomTag;

/** The rows of buttons, in the order a coach thinks through a basket. */
export const TAG_ROWS = ["Started", "Action", "Move", "Defense", "Yours"] as const;
type TagInfo = {
  tag: PlayTag; row: (typeof TAG_ROWS)[number]; label: string; short: string; key: string;
  /** Hover text for an abbreviation. */ hint?: string;
  /** No longer a button. Clips saved with it keep it, and it lights the button it was merged `into`, if any. */
  old?: { into?: PlayTag };
};
export const PLAY_TAGS: TagInfo[] = [
  { tag: "transition", row: "Started", label: "Transition", short: "Trans", key: "t" },
  { tag: "off_turnover", row: "Started", label: "Pts off TO", short: "Off TO", key: "o", hint: "Points off a turnover" },
  { tag: "second_chance", row: "Started", label: "2nd chance", short: "2nd ch", key: "s", hint: "Putbacks too" },
  { tag: "set", row: "Started", label: "Set", short: "Set", key: "e", hint: "A called set play" },
  { tag: "blob", row: "Started", label: "BLOB", short: "BLOB", key: "d", hint: "Baseline out of bounds" },
  { tag: "slob", row: "Started", label: "SLOB", short: "SLOB", key: "f", hint: "Sideline out of bounds" },
  { tag: "press_break", row: "Started", label: "Press break", short: "Press brk", key: "b" },
  { tag: "catch_shoot", row: "Action", label: "Catch & shoot", short: "C&S", key: "c", hint: "Drive & kick too" },
  { tag: "ball_screen", row: "Action", label: "Ball screen", short: "Ball scr", key: "k", hint: "Pick & roll, pick & pop, handoff" },
  { tag: "cut", row: "Action", label: "Cut", short: "Cut", key: "g", hint: "Off a screen too" },
  { tag: "post_up", row: "Action", label: "Post-up", short: "Post", key: "u" },
  { tag: "drive_left", row: "Move", label: "Drove left", short: "Left", key: "l" },
  { tag: "drive_right", row: "Move", label: "Drove right", short: "Right", key: "r" },
  { tag: "finish_left", row: "Move", label: "Finished left", short: "Fin. left", key: "1" },
  { tag: "finish_right", row: "Move", label: "Finished right", short: "Fin. right", key: "2" },
  { tag: "pull_up", row: "Move", label: "Pull-up jumper", short: "Pull-up", key: "j" },
  { tag: "custom:Floater", row: "Move", label: "Floater", short: "Floater", key: "a" }, // began as a tag the coach made up
  { tag: "vs_zone", row: "Defense", label: "Vs zone", short: "Zone", key: "z" },
  { tag: "vs_press", row: "Defense", label: "Vs press", short: "Press", key: "v" },

  { tag: "putback", row: "Started", label: "Putback", short: "Putback", key: "", old: { into: "second_chance" } },
  { tag: "pick_roll", row: "Action", label: "Pick & roll", short: "P&R", key: "", old: { into: "ball_screen" } },
  { tag: "pick_pop", row: "Action", label: "Pick & pop", short: "P&P", key: "", old: { into: "ball_screen" } },
  { tag: "handoff", row: "Action", label: "Handoff", short: "DHO", key: "", old: { into: "ball_screen" } },
  { tag: "drive_kick", row: "Action", label: "Drive & kick", short: "Kick", key: "", old: { into: "catch_shoot" } },
  { tag: "off_screen", row: "Action", label: "Off screen", short: "Screen", key: "", old: { into: "cut" } },
  { tag: "isolation", row: "Action", label: "Isolation", short: "Iso", key: "", old: {} },
  { tag: "broken_play", row: "Action", label: "Broken play", short: "Broken", key: "", old: {} },
  { tag: "crossover", row: "Move", label: "Crossover", short: "Cross", key: "", old: {} },
  { tag: "spin", row: "Move", label: "Spin", short: "Spin", key: "", old: {} },
  { tag: "vs_man", row: "Defense", label: "Vs man", short: "Man", key: "", old: {} },
];
/** The coach's own tags taken off the buttons with those, by name. Free throws and and-ones are labeled without a tag. */
const OLD_CUSTOM = new Map<string, { into?: PlayTag }>([
  ["hit roller", { into: "ball_screen" }], ["catch and shoot mid", { into: "catch_shoot" }], ["vs 1-2-2 press", { into: "vs_press" }],
  ...["ft", "and 1", "paint", "up and under", "jump stop", "jab right"].map((name) => [name, {}] as const),
]);
const BUILT_IN = new Map(PLAY_TAGS.map((t) => [t.tag, t]));

const CUSTOM = "custom:";
export const CUSTOM_MAX = 24;
export const isCustom = (tag: string): tag is CustomTag => tag.startsWith(CUSTOM);
export function tagInfo(tag: PlayTag): TagInfo {
  const label = isCustom(tag) ? tag.slice(CUSTOM.length) : tag;
  return BUILT_IN.get(tag) ?? { tag, row: "Yours", label, short: label, key: "", old: OLD_CUSTOM.get(label.toLowerCase()) };
}
/** The button a saved tag shows on: the one it was merged into, or its own. */
export const buttonFor = (tag: PlayTag): PlayTag => tagInfo(tag).old?.into ?? tag;

/** The tag for a name the coach typed: one that already exists if the name matches, else a new one. */
export function tagNamed(name: string, custom: PlayTag[]): PlayTag | null {
  const label = name.replace(/\s+/g, " ").trim().slice(0, CUSTOM_MAX).trim();
  if (!label) return null;
  const same = (t: TagInfo) => t.label.toLowerCase() === label.toLowerCase();
  return buttonFor([...PLAY_TAGS, ...custom.map(tagInfo)].find(same)?.tag ?? `${CUSTOM}${label}`);
}

/** A tag's name on one basket. Transition on a three is a transition 3, with no second tap. */
const isThree = (e: ClipEvent) => e.points === 3 && e.extra?.play !== "and_one"; // that's a two plus a free throw
export const labelOn = (e: ClipEvent, t: TagInfo) => (t.tag === "transition" && isThree(e) ? "Transition 3" : t.label);

/** How often each of the coach's own tags has been used. */
export function tagRank(tags: string[]) {
  const n = new Map<string, number>();
  for (const t of tags) if (isCustom(t)) n.set(t, (n.get(t) ?? 0) + 1);
  return n;
}

/** The coach's own tags among some saved ones, most used first, then by name. */
export function customTags(tags: string[], rank?: Map<string, number>): PlayTag[] {
  return [...new Set(tags.filter(isCustom))].filter((t) => !BUILT_IN.has(t)).sort((a, b) => (rank?.get(b) ?? 0) - (rank?.get(a) ?? 0) || a.localeCompare(b));
}

/** Tags that can't both be true of one basket: turning one on turns the other off. */
export const EXCLUSIVE: Partial<Record<PlayTag, PlayTag>> = {
  drive_left: "drive_right", drive_right: "drive_left",
  blob: "slob", slob: "blob", vs_zone: "vs_man", finish_left: "finish_right", finish_right: "finish_left",
};

/**
 * A row of event_tags. value 'no' means the coach took off a tag the Tally suggested. Source 'tally' is a copy of the
 * Tally's own tags, kept for the players' link, which can't read the play-by-play.
 */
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

/** A missed shot or free throw found on the film that the coach hasn't thrown out. */
export const isMiss = (e: ClipEvent) => !e.extra?.rejected && (e.type === "missed_fg" || e.type === "ft_missed");

/** Every basket's tags: what the coach tapped, plus what the Tally proves unless the coach took it off. */
export function tagsByEvent(events: ClipEvent[], plays: TallyEventRow[], rows: TagRow[]) {
  // Matched on the running score, so this works for a side the Tally tracked as a team too.
  const tallyId = new Map([...matchTally(events, plays, "us"), ...matchTally(events, plays, "opp")].map((m) => [m.eventId, m.tallyId]));
  const out = new Map<string, Tagged[]>();
  for (const e of events) {
    if (!isBasket(e) && !isMiss(e)) continue;
    const mine = rows.filter((r) => r.event_id === e.id);
    const said = new Map(mine.filter((r) => r.source !== "tally").map((r) => [r.tag, r.value !== "no"]));
    const id = tallyId.get(e.id);
    // The play-by-play is always newer than the copy.
    const auto: string[] = plays.length ? (id ? tagsFromTally(id, plays) : []) : mine.filter((r) => r.source === "tally").map((r) => r.tag);
    const tags: Tagged[] = [];
    for (const tag of [...BUILT_IN.keys(), ...customTags(mine.map((r) => r.tag))]) {
      if (said.get(tag)) tags.push({ tag, by: "coach" });
      else if (!said.has(tag) && auto.includes(tag)) tags.push({ tag, by: "tally" });
    }
    out.set(e.id, tags);
  }
  return out;
}

/** What the Play types page groups by: each tag, plus the mixes the staff asks about. */
export type PlayGroup = PlayTag | "transition_3" | "none";
const MAIN_GROUPS: { key: PlayGroup; label: string }[] = [
  { key: "transition", label: "Transition" }, { key: "transition_3", label: "Transition 3s" },
  { key: "off_turnover", label: "Points off TO" }, 
  { key: "second_chance", label: "2nd chance" }, { key: "catch_shoot", label: "Catch & shoot" },
  { key: "drive_left", label: "Drove left" },
  { key: "drive_right", label: "Drove right" },
];
const MAIN = new Set(MAIN_GROUPS.map((g) => g.key));
/** The main play types always, any other tag once a basket has it, then the baskets with none. */
export function playGroups(used: Iterable<PlayTag>): { key: PlayGroup; label: string }[] {
  const on = new Set(used);
  const extra = [...PLAY_TAGS.map((t) => t.tag).filter((t) => on.has(t)), ...customTags([...on])].filter((t) => !MAIN.has(t));
  return [...MAIN_GROUPS, ...extra.map((t) => ({ key: t, label: tagInfo(t).label })), { key: "none", label: "No play type yet" }];
}

export function inGroup(group: PlayGroup, e: ClipEvent, tags: Tagged[]) {
  if (group === "none") return !tags.length;
  const has = (t: PlayTag) => tags.some((x) => x.tag === t);
  if (group === "transition_3") return has("transition") && isThree(e);
  return has(group);
}
