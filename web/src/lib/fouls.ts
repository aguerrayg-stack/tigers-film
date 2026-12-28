import { FOULED, groupOf } from "./tagGroups";
import type { ClipEvent } from "./types";

/** Seconds between a basket or free throw and the next free throw of the same trip. Their clips show the same film. */
const SAME_TRIP_S = 20;

const at = (e: ClipEvent) => e.t_event_s ?? e.t_start_s;
const FREE_THROWS = ["ft_2of2", "ft_1of2", "ft_1of1"];

/**
 * Each play once, for watching film. The scoreboard makes a clip for every point, so two free throws, or a basket
 * and its and-one, are two clips of the same play. Keeps the earlier one, which shows the foul. `fouled`: ids of the
 * plays that kept a free throw. Points are counted from all the clips, never from these.
 */
export function oncePerFoul<T>(list: T[], eventOf: (item: T) => ClipEvent): { clips: T[]; fouled: Set<string> } {
  const repeats = new Set<string>(), fouled = new Set<string>();
  const last = new Map<string, { t: number; id: string }>(); // each player's play still going on
  for (const e of list.map(eventOf).sort((a, b) => at(a) - at(b))) {
    const ft = e.type === "ft_made" || FREE_THROWS.includes(e.extra?.play ?? "");
    if (ft || e.extra?.play === "and_one") fouled.add(e.id);
    if (!e.jersey_read || !e.confirmed_at || !(ft || e.type === "made_fg")) continue; // no telling whose it is
    const who = `${e.game_id} ${e.side} ${e.jersey_read}`, before = last.get(who);
    const same = ft && before && at(e) - before.t <= SAME_TRIP_S;
    if (same) { repeats.add(e.id); fouled.delete(e.id); fouled.add(before.id); }
    last.set(who, { t: at(e), id: same ? before.id : e.id });
  }
  return { clips: list.filter((x) => !repeats.has(eventOf(x).id)), fouled };
}

/** A clip's tags with "Fouled" in place of the coach's own FT tag. */
export const withFoul = (tags: string[], fouled: boolean) => (fouled ? [FOULED, ...tags.filter((t) => groupOf(t) !== FOULED || /and/i.test(t))] : tags);
