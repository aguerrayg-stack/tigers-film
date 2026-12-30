import { kindOf, playOf } from "./scorers";
import type { ClipEvent, StatLine } from "./types";

/*
 * Shot charts.
 *
 * Today the numbers come from the Tiger Tally (rim / mid / 3 made-attempted per player)
 * and the made baskets the coach confirmed on film. Shot locations are optional: when an
 * event has shot_x / shot_y (set by the coach tapping the court now, or by the engine
 * later), it shows as a dot and its zone is worked out from the spot.
 *
 * Court coordinates are in FEET with the origin at the center of the rim:
 *   x: -25 (left sideline, looking at the basket from half court) .. +25 (right sideline)
 *   y: -5.25 (baseline) .. 41.75 (half-court line), growing away from the basket
 * Always the half court the shooter attacked, so both halves of a game share one chart.
 * Dimensions follow the NFHS (high school) court.
 */

export const COURT = {
  halfWidth: 25,
  baselineY: -5.25,          // rim center is 63 in from the baseline
  halfCourtY: 41.75,         // 47 ft from the baseline
  threeR: 19.75,             // 19 ft 9 in
  laneHalfWidth: 6,          // 12 ft lane
  ftLineY: 13.75,            // 15 ft from the backboard, which is 4 ft in from the baseline
  ftCircleR: 6,
  backboardY: -1.25,
  backboardHalf: 3,
  rimR: 0.75,
} as const;

/** The three zones the Tally tracks. */
export type Zone = "rim" | "mid" | "three";
export const ZONES: Zone[] = ["rim", "mid", "three"];
export const ZONE_LABEL: Record<Zone, string> = { rim: "Rim / paint", mid: "Midrange", three: "3-point" };

/** Finer zones a located shot can have (event-model.md). Each rolls up into a Tally zone. */
export type FineZone = "rim" | "paint" | "midrange" | "corner3" | "wing3" | "top3";
export const FINE_TO_ZONE: Record<FineZone, Zone> = {
  rim: "rim", paint: "rim", midrange: "mid", corner3: "three", wing3: "three", top3: "three",
};

export function isThree(x: number, y: number) {
  if (y <= 0) return Math.abs(x) >= COURT.threeR;            // straight corner lines
  return Math.hypot(x, y) >= COURT.threeR;
}

/** Fine zone for a spot on the court. */
export function zoneOf(x: number, y: number): FineZone {
  if (isThree(x, y)) {
    if (y <= 0 + 3) return "corner3";                         // corner: up to ~3 ft above rim level
    const angle = Math.abs((Math.atan2(x, y) * 180) / Math.PI); // 0 = straight on
    return angle < 22.5 ? "top3" : "wing3";
  }
  if (Math.hypot(x, y) <= 4) return "rim";                    // within 4 ft of the rim
  if (Math.abs(x) <= COURT.laneHalfWidth && y <= COURT.ftLineY) return "paint";
  return "midrange";
}

export type MA = { m: number; a: number };
export type ZoneTotals = Record<Zone, MA>;
export const emptyZones = (): ZoneTotals => ({ rim: { m: 0, a: 0 }, mid: { m: 0, a: 0 }, three: { m: 0, a: 0 } });

export function addZones(into: ZoneTotals, z: ZoneTotals) {
  for (const k of ZONES) { into[k].m += z[k].m; into[k].a += z[k].a; }
  return into;
}

export const pct = (x: MA) => (x.a ? x.m / x.a : null);
export const fmtPct = (x: MA) => (x.a ? `${Math.round((x.m / x.a) * 100)}%` : "–");

// Header spellings for zone columns in the Tally (RIM M / RIM A), Hudl and hand-made sheets.
const ZONE_KEYS: Record<"rim" | "mid", { m: string[]; a: string[]; ma: string[] }> = {
  rim: {
    m: ["rimm", "rimmade", "rimfgm", "paintm", "paintmade", "paintfgm", "layupsm", "layupm"],
    a: ["rima", "rimatt", "rimfga", "painta", "paintatt", "paintfga", "layupsa", "layupa"],
    ma: ["rim", "rimma", "rimm-a", "paint", "paintma", "layups"],
  },
  mid: {
    m: ["midm", "midmade", "midfgm", "midrangem", "midrangemade", "jumperm"],
    a: ["mida", "midatt", "midfga", "midrangea", "midrangeatt", "jumpera"],
    ma: ["mid", "midma", "midrange", "midrangema", "jumpers"],
  },
};

const norm = (h: string) => h.toLowerCase().replace(/[\s_.()/]/g, "");
const toInt = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^\d+$/.test(s) ? Number(s) : null;
};

function readZone(extra: Record<string, unknown>, zone: "rim" | "mid"): MA | null {
  const byKey = new Map(Object.entries(extra).map(([k, v]) => [norm(k), v]));
  const keys = ZONE_KEYS[zone];
  const m = keys.m.map((k) => toInt(byKey.get(k))).find((v) => v != null);
  const a = keys.a.map((k) => toInt(byKey.get(k))).find((v) => v != null);
  if (m != null && a != null) return { m, a };
  for (const k of keys.ma) {
    const hit = /^\s*(\d+)\s*[-/]\s*(\d+)\s*$/.exec(String(byKey.get(k.replace("-", "")) ?? byKey.get(k) ?? ""));
    if (hit) return { m: Number(hit[1]), a: Number(hit[2]) };
  }
  return null;
}

/**
 * Zone made-attempted for one box score line. Rim and mid come from the Tally's zone
 * columns (kept in `extra`); 3s come from 3PM/3PA. If only one of rim/mid is in the file,
 * the other is what is left of the field goals.
 */
export function zonesOfLine(l: StatLine & { extra?: Record<string, unknown> | null }): ZoneTotals & { known: boolean } {
  const extra = l.extra ?? {};
  const three = { m: l.fg3m ?? 0, a: l.fg3a ?? 0 };
  const two = { m: Math.max(0, (l.fgm ?? 0) - three.m), a: Math.max(0, (l.fga ?? 0) - three.a) };
  let rim = readZone(extra, "rim");
  let mid = readZone(extra, "mid");
  if (rim && !mid) mid = { m: Math.max(0, two.m - rim.m), a: Math.max(0, two.a - rim.a) };
  if (mid && !rim) rim = { m: Math.max(0, two.m - mid.m), a: Math.max(0, two.a - mid.a) };
  return {
    rim: rim ?? { m: 0, a: 0 },
    mid: mid ?? { m: 0, a: 0 },
    three,
    known: !!(rim && mid),
  };
}

/** Whole-team zones: player lines summed, or the team line when the side was tracked team-only. */
export function teamZones(lines: StatLine[]) {
  const players = lines.filter((l) => !l.is_team_total);
  const use = players.some((l) => (l.fga ?? 0) > 0) ? players : lines.filter((l) => l.is_team_total).slice(0, 1);
  const total = emptyZones();
  let known = use.length > 0;
  for (const l of use) { const z = zonesOfLine(l); addZones(total, z); known &&= z.known; }
  if (!known) {
    // Players have no zones, but a whole-team shot chart (Hudl) may sit on the team-total line.
    const teamLine = lines.find((l) => l.is_team_total && zonesOfLine(l).known);
    if (teamLine) { const z = zonesOfLine(teamLine); return { zones: { rim: z.rim, mid: z.mid, three: z.three }, known: true, unknown2a: 0 }; }
  }
  // Two-point shots whose zone the file didn't say, so the chart can be honest about them.
  const fg2a = use.reduce((s, l) => s + Math.max(0, (l.fga ?? 0) - (l.fg3a ?? 0)), 0);
  const unknown2a = known ? 0 : Math.max(0, fg2a - total.rim.a - total.mid.a);
  return { zones: total, known, unknown2a };
}

/** A made basket on film, with its spot if someone placed it. */
export type FilmShot = {
  id: string; game_id: string; points: number; made: true; zone: Zone | null; fine: FineZone | null;
  x: number | null; y: number | null; scorer_key: string | null; label: string; t: number;
  period: number | null; clip_path: string | null; side: "us" | "opp" | null;
};

/** Confirmed made field goals from the made-baskets screen (free throws left out). */
export function filmShots(events: (ClipEvent & { shot_x?: number | null; shot_y?: number | null; zone?: string | null })[]): FilmShot[] {
  const out: FilmShot[] = [];
  for (const e of events) {
    if (!e.confirmed_at || e.extra?.rejected) continue;
    const k = kindOf(e);
    if (k !== "fg2" && k !== "fg3") continue;
    const has = e.shot_x != null && e.shot_y != null && !e.extra?.shot_zone;
    const fine = has ? zoneOf(Number(e.shot_x), Number(e.shot_y)) : (e.zone as FineZone | null) ?? null;
    out.push({
      id: e.id, game_id: e.game_id, points: playOf(e) === "and_one" ? 2 : e.points ?? 0, made: true,
      fine, zone: fine ? FINE_TO_ZONE[fine] ?? null : k === "fg3" ? "three" : null,
      x: has ? Number(e.shot_x) : null, y: has ? Number(e.shot_y) : null,
      scorer_key: e.extra?.scorer_key ?? null, label: e.extra?.scorer_label ?? e.title ?? "",
      t: e.t_event_s ?? e.t_start_s, period: e.period, clip_path: e.clip_path, side: e.side,
    });
  }
  return out;
}

/** Key that follows one of our players across games: jersey number. Opponents add the team name. */
export function seasonKey(side: "us" | "opp", jersey: string | null, opponent?: string) {
  return side === "us" ? `us:${jersey ?? ""}` : `opp:${(opponent ?? "").toLowerCase()}:${jersey ?? ""}`;
}

/** A field goal attempt with the spot it was taken from (the shots table: Tiger Tally app, later the engine). */
export type LocShot = {
  id: string; game_id: string; side: "us" | "opp"; jersey: string | null; player_name: string | null;
  made: boolean; points: number; x: number; y: number; zone: FineZone | null; period: number | null;
  clock_s: number | null; source: string;
};

/** Made-attempted by zone from located shots. Every attempt has a spot, so the split is known. */
export function zonesOfShots(shots: LocShot[]): ZoneTotals {
  const z = emptyZones();
  for (const s of shots) {
    const zone = FINE_TO_ZONE[(s.zone ?? zoneOf(Number(s.x), Number(s.y))) as FineZone] ?? (s.points === 3 ? "three" : "mid");
    z[zone].a++; if (s.made) z[zone].m++;
  }
  return z;
}

/** Made-attempted by fine zone (rim, paint, midrange, corner 3, wing 3, top 3). */
export function fineZonesOfShots(shots: LocShot[]) {
  const out: Record<FineZone, MA> = { rim: { m: 0, a: 0 }, paint: { m: 0, a: 0 }, midrange: { m: 0, a: 0 }, corner3: { m: 0, a: 0 }, wing3: { m: 0, a: 0 }, top3: { m: 0, a: 0 } };
  for (const s of shots) {
    const f = (s.zone ?? zoneOf(Number(s.x), Number(s.y))) as FineZone;
    if (!out[f]) continue;
    out[f].a++; if (s.made) out[f].m++;
  }
  return out;
}

export const FINE_LABEL: Record<FineZone, string> = {
  rim: "At the rim", paint: "Paint", midrange: "Midrange", corner3: "Corner 3", wing3: "Wing 3", top3: "Top 3",
};
