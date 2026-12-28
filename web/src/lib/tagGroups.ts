import { tagInfo, PLAY_TAGS } from "./playTags";

/**
 * Play types that say nearly the same thing, merged for reviewing film: drove left and drove right
 * are both "Off the dribble". Tagging keeps the exact tag; this only sorts and filters clips.
 */
export const DEFENSE = "Defense";
export const NO_TYPE = "No play type yet";
/** They got to the free throw line. */
export const FOULED = "Fouled";
const YOURS = "Your tags";
/** In the order a clip is filed when it has tags from several groups: how the play started comes first. */
const GROUPS: { name: string; tags: string[]; /** The coach's own tags that belong here, by name. */ like?: RegExp }[] = [
  { name: "Second chances", tags: ["putback", "second_chance"], like: /put ?back|tip.?in|o.?board|off.* rebound/i },
  { name: "Out of bounds", tags: ["blob", "slob"], like: /inbound|\bblob\b|\bslob\b/i },
  { name: "Sets", tags: ["set"] },
  { name: "Press break", tags: ["press_break"] },
  { name: "Transition", tags: ["transition", "off_turnover"], like: /transition|fast ?break|turnover|steal/i },
  { name: "Ball screens", tags: ["ball_screen", "pick_roll", "pick_pop", "handoff"], like: /roller|screen|pick|\bpnr\b|\bdho\b/i },
  { name: "Catch & shoot", tags: ["catch_shoot", "drive_kick"], like: /catch|spot.?up|kick/i },
  { name: "Off the ball", tags: ["cut", "off_screen"], like: /\bcut|back ?door/i },
  { name: "Off the dribble", tags: ["isolation", "drive_left", "drive_right", "crossover", "spin", "pull_up", "finish_left", "finish_right"], like: /\bjab|drive|drove|\biso|pull.?up|euro|hesi|step.?back|cross|spin/i },
  { name: "Inside", tags: ["post_up", "custom:Floater"], like: /post|paint|dunk|lay.?up|floater|hook|jump stop|up and under|up & under/i },
  { name: "Broken plays", tags: ["broken_play"], like: /broken|loose/i },
];
export const GROUP_ORDER = [...GROUPS.map((g) => g.name), YOURS, FOULED, NO_TYPE];

const BUILT_IN = new Map<string, string>([
  ...GROUPS.flatMap((g) => g.tags.map((t) => [PLAY_TAGS.find((p) => p.tag === t)!.label, g.name] as const)),
  ...PLAY_TAGS.filter((t) => t.row === "Defense").map((t) => [tagInfo(t.tag).label, DEFENSE] as const),
  ["Transition 3", "Transition"],
]);

/** Which group a tag's name belongs to. A tag the coach made up is matched on its words. */
export function groupOf(label: string): string {
  const known = BUILT_IN.get(label);
  if (known) return known;
  if (/^vs\b|zone|press|\bman\b/i.test(label)) return DEFENSE;
  if (/^(ft|fts|free throws?|fouled|and.?(1|one))$/i.test(label)) return FOULED;
  return GROUPS.find((g) => g.like?.test(label))?.name ?? YOURS;
}

/** The one group a clip is filed under, so it's never listed twice. `prefer`: tags being looked for right now. */
export function mainGroup(tags: string[], prefer: string[] = []): string {
  const names = (from: string[]) => from.map(groupOf).filter((g) => g !== DEFENSE);
  const has = new Set(names(tags.filter((t) => prefer.includes(t))));
  if (!has.size) for (const g of names(tags)) has.add(g);
  return GROUP_ORDER.find((g) => has.has(g)) ?? NO_TYPE;
}

/** Does a clip fit the picked tags? Any one of the picked play types, against any one of the picked defenses. */
export function fitsTags(tags: string[], picked: string[]) {
  const def = picked.filter((t) => groupOf(t) === DEFENSE), how = picked.filter((t) => groupOf(t) !== DEFENSE);
  const any = (want: string[]) => !want.length || want.some((t) => tags.includes(t));
  return any(how) && any(def);
}

export type TagGroup = { name: string; /** Clips with any of its tags. */ n: number; tags: [string, number][] };

/** The groups some clips use, each with its tags and how many clips have them. */
export function tagGroups(clips: string[][]): TagGroup[] {
  const out = new Map<string, { n: number; tags: Map<string, number> }>();
  for (const tags of clips) {
    for (const name of new Set(tags.map(groupOf))) {
      const g = out.get(name) ?? { n: 0, tags: new Map() };
      g.n++;
      for (const t of new Set(tags)) if (groupOf(t) === name) g.tags.set(t, (g.tags.get(t) ?? 0) + 1);
      out.set(name, g);
    }
  }
  return [...GROUP_ORDER, DEFENSE].flatMap((name) => {
    const g = out.get(name);
    return g ? [{ name, n: g.n, tags: [...g.tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }] : [];
  });
}

/** What's picked, in a few words, for a button. */
export function pickedLabel(picked: string[], groups: TagGroup[]) {
  if (!picked.length) return "";
  const whole = groups.filter((g) => g.tags.every(([t]) => picked.includes(t)));
  const rest = picked.filter((t) => !whole.some((g) => g.tags.some(([x]) => x === t)));
  const names = [...whole.map((g) => (g.name === DEFENSE ? "Any defense" : g.name)), ...rest];
  return names.length > 2 ? `${names[0]} + ${names.length - 1} more` : names.join(" + ");
}
