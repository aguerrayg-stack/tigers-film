import { COURT, isThree, type FineZone, type LocShot } from "./shots";

/*
 * The half court cut into the same 14 zones Hudl uses, basket at the top. Left and right are as you
 * face the basket. A zone is all a coach has to pick for a shot; no exact spot is needed.
 */

export type ZoneId = "corner3_left" | "baseline_left" | "paint_top_left" | "paint_top_right" | "baseline_right" | "corner3_right"
  | "paint_low_left" | "paint_low_right" | "wing_mid_left" | "wing_mid_right" | "top_key" | "wing3_left" | "wing3_right" | "top3";

export const W = COURT.halfWidth * 2;                       // 50 ft
export const SHORT = 33;                                    // enough court for every zone
export const sx = (x: number) => x + COURT.halfWidth;
export const sy = (y: number) => y - COURT.baselineY;

const R = COURT.threeR, L = COURT.laneHalfWidth, FT = COURT.ftLineY;
/** Splits close shots from the ones farther out: about the top of the block. */
const LOW_Y = 7;
const CORNER_Y = 3;                                         // corner threes run to 3 ft past the rim, as in zoneOf
const WEDGE_DEG = 22.5;                                     // the top is this far either side of straight on
const WEDGE = Math.tan((WEDGE_DEG * Math.PI) / 180);
const ARC_AT_LANE = sy(Math.sqrt(R * R - L * L)), ARC_AT_LOW = Math.sqrt(R * R - LOW_Y * LOW_Y);

export const INSIDE = `M${sx(-R)} 0 L${sx(-R)} ${sy(0)} A${R} ${R} 0 0 0 ${sx(R)} ${sy(0)} L${sx(R)} 0 Z`;
export const PAINT = `M${sx(-L)} 0 V${sy(FT)} H${sx(L)} V0 Z`;

export type ZoneShape = {
  id: ZoneId; name: string; points: 2 | 3; fine: FineZone; d: (h: number) => string;
  /** Where its number goes, and where a shot picked by zone is saved, in court feet. */ at: [number, number]; spot: [number, number]; small?: boolean;
};

/** Painted in this order: each zone covers part of the one before it. */
export const ZONE_SHAPES: ZoneShape[] = [
  { id: "wing3_left", name: "Left wing 3", points: 3, fine: "wing3", d: (h) => `M0 0 H${W / 2} V${h} H0 Z`, at: [-20, 18.5], spot: [-17.2, 23] },
  { id: "wing3_right", name: "Right wing 3", points: 3, fine: "wing3", d: (h) => `M${W / 2} 0 H${W} V${h} H${W / 2} Z`, at: [20, 18.5], spot: [17.2, 23] },
  { id: "top3", name: "Top 3", points: 3, fine: "top3", d: (h) => `M${sx(0)} ${sy(0)} L${sx(-WEDGE * (h - sy(0)))} ${h} H${sx(WEDGE * (h - sy(0)))} Z`, at: [0, 23], spot: [0, 24] },
  { id: "corner3_left", name: "Left corner 3", points: 3, fine: "corner3", d: () => `M0 0 H${sx(-R) + 1} V${sy(CORNER_Y)} H0 Z`, at: [-22.4, -1.2], spot: [-23, 0], small: true },
  { id: "corner3_right", name: "Right corner 3", points: 3, fine: "corner3", d: () => `M${W} 0 H${sx(R) - 1} V${sy(CORNER_Y)} H${W} Z`, at: [22.4, -1.2], spot: [23, 0], small: true },
  { id: "wing_mid_left", name: "Left elbow and wing", points: 2, fine: "midrange", d: () => INSIDE, at: [-11.4, 10.4], spot: [-12, 11] },
  { id: "wing_mid_right", name: "Right elbow and wing", points: 2, fine: "midrange", d: () => `M${W / 2} 0 H${sx(R)} V${sy(0)} A${R} ${R} 0 0 1 ${W / 2} ${sy(R)} Z`, at: [11.4, 10.4], spot: [12, 11] },
  { id: "baseline_left", name: "Left baseline", points: 2, fine: "midrange", d: () => `M${sx(-R)} 0 V${sy(0)} A${R} ${R} 0 0 0 ${sx(-ARC_AT_LOW)} ${sy(LOW_Y)} H${W / 2} V0 Z`, at: [-12.8, 0.4], spot: [-12.8, 1.4] },
  { id: "baseline_right", name: "Right baseline", points: 2, fine: "midrange", d: () => `M${sx(R)} 0 V${sy(0)} A${R} ${R} 0 0 1 ${sx(ARC_AT_LOW)} ${sy(LOW_Y)} H${W / 2} V0 Z`, at: [12.8, 0.4], spot: [12.8, 1.4] },
  { id: "top_key", name: "Top of the key", points: 2, fine: "midrange", d: () => `M${sx(-L)} ${sy(FT)} V${ARC_AT_LANE} A${R} ${R} 0 0 0 ${sx(L)} ${ARC_AT_LANE} V${sy(FT)} Z`, at: [0, 16.2], spot: [0, 16.2] },
  { id: "paint_low_left", name: "Paint, left side", points: 2, fine: "paint", d: () => `M${sx(-L)} ${sy(LOW_Y)} H${sx(0)} V${sy(FT)} H${sx(-L)} Z`, at: [-3, 10.1], spot: [-3, 10], small: true },
  { id: "paint_low_right", name: "Paint, right side", points: 2, fine: "paint", d: () => `M${sx(0)} ${sy(LOW_Y)} H${sx(L)} V${sy(FT)} H${sx(0)} Z`, at: [3, 10.1], spot: [3, 10], small: true },
  { id: "paint_top_left", name: "At the basket, left side", points: 2, fine: "rim", d: () => `M${sx(-L)} 0 H${sx(0)} V${sy(LOW_Y)} H${sx(-L)} Z`, at: [-3, 1.6], spot: [-2.5, 1], small: true },
  { id: "paint_top_right", name: "At the basket, right side", points: 2, fine: "rim", d: () => `M${sx(0)} 0 H${sx(L)} V${sy(LOW_Y)} H${sx(0)} Z`, at: [3, 1.6], spot: [2.5, 1], small: true },
];
export const ZONE = Object.fromEntries(ZONE_SHAPES.map((z) => [z.id, z])) as Record<ZoneId, ZoneShape>;

/** The zone a shot was taken from. A shot already known to be a two or a three stays one, even right at the line. */
export function zoneIdOf(s: Pick<LocShot, "x" | "y" | "zone">): ZoneId {
  const x = Number(s.x), y = Number(s.y), side = x < 0 ? "left" : "right";
  if (s.zone ? s.zone.endsWith("3") : isThree(x, y)) {
    if (s.zone ? s.zone === "corner3" : y <= CORNER_Y) return `corner3_${side}`;
    if (s.zone ? s.zone === "top3" : Math.abs((Math.atan2(x, y) * 180) / Math.PI) < WEDGE_DEG) return "top3";
    return `wing3_${side}`;
  }
  if (Math.abs(x) <= L) return y > FT ? "top_key" : y > LOW_Y ? `paint_low_${side}` : `paint_top_${side}`;
  return y > LOW_Y ? `wing_mid_${side}` : `baseline_${side}`;
}
