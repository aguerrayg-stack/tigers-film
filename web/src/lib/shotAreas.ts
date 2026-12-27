import { COURT, FINE_LABEL, ZONES, fineZonesOfShots, zoneOf, type FineZone, type LocShot, type MA, type ZoneTotals } from "./shots";

/** The court cut into the spots a coach talks about. Left and right are as you face the basket. */
export type Area = "rim" | "paint" | "midL" | "midC" | "midR" | "cornerL" | "cornerR" | "wingL" | "wingR" | "top";

export function areaOf(s: Pick<LocShot, "x" | "y" | "zone">): Area {
  const x = Number(s.x), y = Number(s.y), z = s.zone ?? zoneOf(x, y);
  if (z === "rim" || z === "paint") return z;
  if (z === "top3") return "top";
  if (z === "corner3") return x < 0 ? "cornerL" : "cornerR";
  if (z === "wing3") return x < 0 ? "wingL" : "wingR";
  if (Math.abs(x) <= COURT.laneHalfWidth) return "midC";
  return x < 0 ? "midL" : "midR";
}

export function areasOfShots(shots: LocShot[]) {
  const out = new Map<Area, MA>();
  for (const s of shots) {
    const k = areaOf(s), a = out.get(k) ?? { m: 0, a: 0 };
    a.a++; if (s.made) a.m++;
    out.set(k, a);
  }
  return out;
}

export const pps = (x: MA, points: number) => (x.a ? (x.m * points) / x.a : null);

export type Spot = MA & { key: string; label: string; points: number; pps: number };
const FINE: FineZone[] = ["rim", "paint", "midrange", "corner3", "wing3", "top3"];

/** Made-attempted by spot, both sides of the floor together. Only the three Tally zones when no shot has a spot. */
export function spotsOf(zones: ZoneTotals, shots: LocShot[]): Spot[] {
  const row = (key: string, label: string, x: MA, points: number): Spot => ({ ...x, key, label, points, pps: pps(x, points) ?? 0 });
  if (!shots.length) {
    const name = { rim: "Rim and paint", mid: "Midrange", three: "Threes" };
    return ZONES.map((z) => row(z, name[z], zones[z], z === "three" ? 3 : 2)).filter((s) => s.a);
  }
  const f = fineZonesOfShots(shots);
  return FINE.map((z) => row(z, z === "paint" ? "Paint, not at the rim" : FINE_LABEL[z], f[z], z.endsWith("3") ? 3 : 2)).filter((s) => s.a);
}

const WHERE: Record<string, string> = {
  rim: "at the rim", paint: "in the paint away from the rim", midrange: "midrange", mid: "midrange",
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
