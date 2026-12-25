import type { ClipEvent, OppPlayer, Play, StatLine } from "./types";

/** Someone who can be credited with a basket: a Tally line, or the whole opponent when it was tracked team-only. */
export type Scorer = {
  key: string; side: "us" | "opp"; label: string; jersey: string | null; name: string | null;
  fg2: number; fg3: number; ft: number;
};

export function scorerKey(l: Pick<StatLine, "side" | "jersey_number" | "name">) {
  return `${l.side}:${l.jersey_number ?? ""}:${(l.name ?? "").toLowerCase()}`;
}

export function scorersFrom(stats: StatLine[], opponent: string, oppRoster: OppPlayer[] = []): Scorer[] {
  const out: Scorer[] = [];
  for (const l of stats) {
    if (l.is_team_total) continue;
    const fg3 = l.fg3m ?? 0, fgm = l.fgm ?? 0;
    const label = l.jersey_number ? `#${l.jersey_number} ${l.name ?? ""}`.trim()
      : l.side === "opp" && (!l.name || /^team/i.test(l.name)) ? opponent : l.name ?? "Unknown";
    out.push({ key: scorerKey(l), side: l.side, label, jersey: l.jersey_number, name: l.name,
      fg2: Math.max(0, fgm - fg3), fg3, ft: l.ftm ?? 0 });
  }
  if (!out.some((s) => s.side === "opp")) {
    out.push({ key: "opp:team", side: "opp", label: opponent, jersey: null, name: null, fg2: 0, fg3: 0, ft: 0 });
  }
  for (const p of [...oppRoster].sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number))) {
    if (out.some((s) => s.side === "opp" && s.jersey === p.jersey_number)) continue;
    out.push(scorerByNumber("opp", p.jersey_number, p.name));
  }
  return out;
}

/** Someone known only by jersey number (and maybe a name), with no Tally makes to hand out. */
export function scorerByNumber(side: "us" | "opp", jersey: string, name: string | null = null): Scorer {
  const known = name && name !== `#${jersey}` ? name : null;
  return { key: scorerKey({ side, jersey_number: jersey, name: known }), side, label: `#${jersey}${known ? ` ${known}` : ""}`,
    jersey, name: known, fg2: 0, fg3: 0, ft: 0 };
}

/** The plays a score change of this size can be, default first. */
export const PLAYS: Record<number, { play: Play; label: string }[]> = {
  1: [
    { play: "ft_1of2", label: "Free throw: made 1, missed 1" },
    { play: "ft_1of1", label: "Free throw: made, no miss (and-one, or 1 of a 2 of 2)" },
  ],
  2: [
    { play: "fg", label: "2-point basket" },
    { play: "ft_2of2", label: "Free throws: made 2 of 2" },
  ],
  3: [
    { play: "fg", label: "3-pointer" },
    { play: "and_one", label: "And-one: basket + free throw" },
  ],
};

export function playOf(e: Pick<ClipEvent, "points" | "extra">): Play {
  if (e.extra?.play) return e.extra.play;
  if (e.extra?.ft_pair) return "ft_2of2";
  return PLAYS[e.points ?? 0]?.[0]?.play ?? "fg";
}

/** How a play uses up a scorer's Tally makes. */
function uses(points: number, play: Play): { fg2: number; fg3: number; ft: number } {
  if (play === "and_one") return { fg2: 1, fg3: 0, ft: 1 };
  if (play.startsWith("ft")) return { fg2: 0, fg3: 0, ft: points };
  return { fg2: points === 2 ? 1 : 0, fg3: points === 3 ? 1 : 0, ft: 0 };
}

/** What an event counts as by default: a 2 or 3 from the field, or free throws. */
export function kindOf(e: Pick<ClipEvent, "points" | "extra">): "fg2" | "fg3" | "ft" | null {
  const play = playOf(e);
  if (play.startsWith("ft") || e.points === 1) return "ft";
  if (play === "and_one" || e.points === 2) return "fg2";
  if (e.points === 3) return "fg3";
  return null;
}

/** Makes each scorer has left to hand out, after the events the coach already confirmed. */
export function remaining(scorers: Scorer[], events: ClipEvent[]) {
  const left = new Map(scorers.map((s) => [s.key, { fg2: s.fg2, fg3: s.fg3, ft: s.ft }]));
  for (const e of events) {
    if (!e.confirmed_at || !e.extra?.scorer_key) continue;
    const r = left.get(e.extra.scorer_key);
    if (!r) continue;
    const u = uses(e.points ?? 0, playOf(e));
    r.fg2 -= u.fg2; r.fg3 -= u.fg3; r.ft -= u.ft;
  }
  return left;
}

/**
 * Who most likely scored this basket: players on that side who still have makes of
 * that kind left in the Tally, most left first. Everyone else follows so the coach can
 * still pick them.
 */
export function suggest(e: ClipEvent, scorers: Scorer[], left: ReturnType<typeof remaining>) {
  const k = kindOf(e);
  const side = scorers.filter((s) => s.side === e.side);
  const score = (s: Scorer) => (k ? left.get(s.key)?.[k] ?? 0 : 0);
  const likely = side.filter((s) => score(s) > 0).sort((a, b) => score(b) - score(a));
  const rest = side.filter((s) => score(s) <= 0);
  // Only pick for the coach when there's one real candidate; otherwise "most makes left" is a guess.
  const only = likely.length === 1 ? likely[0] : side.length === 1 ? side[0] : undefined;
  return { likely, rest, best: only };
}

/**
 * Some scoreboards' quarter can't always be read (a lone "1" is thin). Fill the gaps from the baskets
 * around them: between two of the same quarter, or before the first one in the 2nd.
 */
export function fillPeriods(events: ClipEvent[]): ClipEvent[] {
  const at = (e: ClipEvent) => e.t_event_s ?? e.t_start_s;
  const known = events.filter((e) => e.source === "auto" && e.period != null).sort((a, b) => at(a) - at(b));
  return events.map((e) => {
    if (e.source !== "auto" || e.period != null) return e;
    const before = known.filter((k) => at(k) <= at(e)).pop()?.period;
    const after = known.find((k) => at(k) > at(e))?.period;
    const period = before != null && before === after ? before : before == null && after === 2 ? 1 : null;
    return { ...e, period };
  });
}
