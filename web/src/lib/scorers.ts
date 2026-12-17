import type { ClipEvent, StatLine } from "./types";

/** Someone who can be credited with a basket: a Tally line, or the whole opponent when it was tracked team-only. */
export type Scorer = {
  key: string; side: "us" | "opp"; label: string; jersey: string | null; name: string | null;
  fg2: number; fg3: number; ft: number;
};

export function scorerKey(l: Pick<StatLine, "side" | "jersey_number" | "name">) {
  return `${l.side}:${l.jersey_number ?? ""}:${(l.name ?? "").toLowerCase()}`;
}

export function scorersFrom(stats: StatLine[], opponent: string): Scorer[] {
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
  return out;
}

/** What an event counts as: a 2 or 3 from the field, or free throws (1, or a pair the coach marked). */
export function kindOf(e: Pick<ClipEvent, "points" | "extra">): "fg2" | "fg3" | "ft" | null {
  if (e.extra?.ft_pair || e.points === 1) return "ft";
  if (e.points === 2) return "fg2";
  if (e.points === 3) return "fg3";
  return null;
}

/** Makes each scorer has left to hand out, after the events the coach already confirmed. */
export function remaining(scorers: Scorer[], events: ClipEvent[]) {
  const left = new Map(scorers.map((s) => [s.key, { fg2: s.fg2, fg3: s.fg3, ft: s.ft }]));
  for (const e of events) {
    if (!e.confirmed_at || !e.extra?.scorer_key) continue;
    const r = left.get(e.extra.scorer_key), k = kindOf(e);
    if (!r || !k) continue;
    r[k] -= k === "ft" ? (e.points ?? 1) : 1;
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
  return { likely, rest, best: likely[0] ?? (side.length === 1 ? side[0] : undefined) };
}
