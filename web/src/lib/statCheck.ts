import type { ClipEvent, StatLine } from "@/lib/types";
import { playOf } from "@/lib/scorers";

export type HudlMake = { jersey: string | null; points: number };
export type Counts = { two: number; three: number; ft: number };
export type CheckRow = {
  jersey: string; name: string;
  film: Counts; tally: Counts | null; hudl: Counts | null;
  /** Which of the stat sources disagree with the confirmed film baskets. */
  off: ("tally" | "hudl")[];
};

const zero = (): Counts => ({ two: 0, three: 0, ft: 0 });
const norm = (j: string | null | undefined) => (j ?? "").replace(/^#/, "").replace(/^0+(?=\d)/, "").trim();

/** What one confirmed made basket adds to its scorer's line. */
export function countsOf(e: Pick<ClipEvent, "points" | "extra">): Counts {
  const pts = e.points ?? 0;
  const c = zero();
  switch (playOf(e)) {
    case "ft_2of2": c.ft = 2; break;
    case "ft_1of2": case "ft_1of1": c.ft = 1; break;
    case "and_one": if (pts - 1 === 3) c.three = 1; else c.two = 1; c.ft = 1; break;
    default: if (pts === 3) c.three = 1; else if (pts === 2) c.two = 1; else if (pts === 1) c.ft = 1;
  }
  return c;
}

/**
 * Line up each player's confirmed film baskets with the Tiger Tally box score and Hudl's made shots.
 * Hudl has no free throws, so only its twos and threes are compared.
 */
export function checkStats(events: ClipEvent[], stats: StatLine[], hudl: HudlMake[]): CheckRow[] {
  const rows = new Map<string, CheckRow>();
  const row = (jersey: string, name: string | null) => {
    let r = rows.get(jersey);
    if (!r) rows.set(jersey, (r = { jersey, name: name ?? "", film: zero(), tally: null, hudl: null, off: [] }));
    if (!r.name && name) r.name = name;
    return r;
  };
  for (const e of events) {
    if (e.side !== "us" || !e.confirmed_at || e.extra?.rejected) continue;
    const j = norm(e.jersey_read);
    if (!j) continue;
    const r = row(j, (e.extra?.scorer_label ?? "").replace(/^#\S+\s*/, "") || null);
    const c = countsOf(e);
    r.film.two += c.two; r.film.three += c.three; r.film.ft += c.ft;
  }
  for (const s of stats) {
    if (s.side !== "us" || s.is_team_total || !norm(s.jersey_number)) continue;
    const r = row(norm(s.jersey_number), s.name);
    r.tally = { two: (s.fgm ?? 0) - (s.fg3m ?? 0), three: s.fg3m ?? 0, ft: s.ftm ?? 0 };
  }
  if (hudl.length) {
    for (const r of rows.values()) r.hudl = zero();
    for (const h of hudl) {
      const j = norm(h.jersey);
      if (!j) continue;
      const r = row(j, null);
      r.hudl ??= zero();
      if (h.points === 3) r.hudl.three++; else r.hudl.two++;
    }
  }
  for (const r of rows.values()) {
    if (r.tally && (r.tally.two !== r.film.two || r.tally.three !== r.film.three || r.tally.ft !== r.film.ft)) r.off.push("tally");
    if (r.hudl && (r.hudl.two !== r.film.two || r.hudl.three !== r.film.three)) r.off.push("hudl");
  }
  return [...rows.values()].sort((a, b) => Number(a.jersey) - Number(b.jersey) || a.jersey.localeCompare(b.jersey));
}
