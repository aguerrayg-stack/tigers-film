import { ZONES, type LocShot, type MA, type ZoneTotals } from "./shots";
import { zoneIdOf, type ZoneId } from "./zones";

/** Made-attempted in each of the 14 zones. */
export function areasOfShots(shots: LocShot[]) {
  const out = new Map<ZoneId, MA>();
  for (const s of shots) {
    const k = zoneIdOf(s), a = out.get(k) ?? { m: 0, a: 0 };
    a.a++; if (s.made) a.m++;
    out.set(k, a);
  }
  return out;
}

export const pps = (x: MA, points: number) => (x.a ? (x.m * points) / x.a : null);

export type Spot = MA & { key: string; label: string; points: number; pps: number };
/** Both sides of the floor together. */
const ROWS: [string, string, ZoneId[], number][] = [
  ["rim", "At the basket", ["paint_top_left", "paint_top_right"], 2], ["paint", "Rest of the paint", ["paint_low_left", "paint_low_right"], 2],
  ["baseline", "Baseline", ["baseline_left", "baseline_right"], 2], ["wing", "Elbows and wings", ["wing_mid_left", "wing_mid_right"], 2], ["key", "Top of the key", ["top_key"], 2],
  ["corner3", "Corner 3", ["corner3_left", "corner3_right"], 3], ["wing3", "Wing 3", ["wing3_left", "wing3_right"], 3], ["top3", "Top 3", ["top3"], 3],
];

/** Made-attempted by spot. Only the three Tally zones when no shot has a spot. */
export function spotsOf(zones: ZoneTotals, shots: LocShot[]): Spot[] {
  const row = (key: string, label: string, x: MA, points: number): Spot => ({ ...x, key, label, points, pps: pps(x, points) ?? 0 });
  if (!shots.length) {
    const name = { rim: "Rim and paint", mid: "Midrange", three: "Threes" };
    return ZONES.map((z) => row(z, name[z], zones[z], z === "three" ? 3 : 2)).filter((s) => s.a);
  }
  const by = areasOfShots(shots);
  return ROWS.map(([key, label, ids, points]) => row(key, label, ids.reduce((n, id) => ({ m: n.m + (by.get(id)?.m ?? 0), a: n.a + (by.get(id)?.a ?? 0) }), { m: 0, a: 0 }), points)).filter((s) => s.a);
}

const WHERE: Record<string, string> = {
  rim: "at the basket", paint: "in the paint away from the basket", mid: "midrange", baseline: "baseline twos", wing: "twos from the elbows and wings", key: "top of the key",
  corner3: "corner threes", wing3: "wing threes", top3: "threes from the top", three: "threes",
};

/** One plain sentence: the best and worst spot, once there are enough shots there to mean something. */
export function shotHeadline(spots: Spot[]): { best: string; worst: string } | null {
  const total = spots.reduce((n, s) => n + s.a, 0);
  const real = spots.filter((s) => s.a >= Math.max(10, total * 0.05)).sort((a, b) => b.pps - a.pps);
  const best = real[0], worst = real.at(-1);
  if (!best || !worst || best.pps - worst.pps < 0.1) return null;
  return { best: `Best: ${WHERE[best.key]}, ${best.m} for ${best.a}.`, worst: `Worst: ${WHERE[worst.key]}, ${worst.m} for ${worst.a}.` };
}
