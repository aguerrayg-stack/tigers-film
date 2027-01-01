import { zoneIdOf } from "./zones";
import type { FineZone, LocShot } from "./shots";
import type { ClipEvent } from "./types";

type Side = "us" | "opp";
const isMake = (e: ClipEvent) => e.type === "made_fg" && (e.points ?? 0) > 1 && !e.extra?.play?.startsWith("ft");
const counts = (e: ClipEvent) => !e.extra?.rejected && (e.type === "missed_fg" ? !e.extra?.fouled : isMake(e));

/** Shots on film that have a zone (or a spot), as shot chart rows. */
export function filmZoneShots(events: ClipEvent[], side: Side): LocShot[] {
  return events.filter((e) => e.side === side && counts(e) && e.shot_x != null && e.shot_y != null).map((e) => {
    const at = { x: Number(e.shot_x), y: Number(e.shot_y), zone: (e.zone ?? null) as FineZone | null };
    return {
      id: e.id, game_id: e.game_id, side, jersey: e.jersey_read, player_name: (e.extra?.scorer_label ?? "").replace(/^#\d+\s*/, "") || null,
      made: e.type !== "missed_fg", points: zoneIdOf(at).includes("3") ? 3 : 2, ...at, period: e.period, clock_s: null, source: "film",
    };
  });
}

/** Shots whose zone the Mac read and nobody has checked. */
export const fromFilmOnly = (events: ClipEvent[], side: Side) =>
  events.filter((e) => e.side === side && counts(e) && e.shot_x != null && e.extra?.shot_spot_by === "film").length;

/** Which way of reading zones is current: the same number as ZONES in the engine's picks.py. */
const ZONES = 2;

/** The film hasn't been asked for this shot's zone, or was asked by an older reader, and nobody else has given one. */
export const zoneUnread = (e: ClipEvent) =>
  counts(e) && !!e.side && (e.extra?.shot_spot_by === "film" || (e.shot_x == null && !e.extra?.shot_spot_by)) &&
  (e.extra?.film_zones ?? 0) < ZONES && Number(e.extra?.board_hidden_s ?? 0) <= 4;

/**
 * How much of a team's film has zones. A shooting percentage is only fair when nearly every miss has one too;
 * until then the chart counts makes.
 */
export function zoneCoverage(events: ClipEvent[], side: Side) {
  const all = events.filter((e) => e.side === side && counts(e));
  const makes = all.filter((e) => e.type !== "missed_fg"), misses = all.filter((e) => e.type === "missed_fg");
  const placed = (l: ClipEvent[]) => l.filter((e) => e.shot_x != null).length;
  return {
    makes: makes.length, makesPlaced: placed(makes), misses: misses.length, missesPlaced: placed(misses),
    percentOk: misses.length > 0 && placed(misses) >= misses.length * 0.9 && placed(makes) >= makes.length * 0.9,
  };
}
