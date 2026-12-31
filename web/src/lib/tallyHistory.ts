import { COURT, FINE_TO_ZONE, zoneOf, type FineZone, type Zone } from "./shots";

/*
 * Tiger Tally app history export ("tiger-history-<time>.json", format "tiger-tally-history").
 * Each game holds every tracked event; field goal attempts carry the spot the manager tapped
 * on the app's court (an SVG 500 x 420, 10 units per foot, rim center at 250, 52.5, basket at
 * the top). We turn those into court feet from the rim center, the app's coordinate system.
 */

const APP_RIM = { x: 250, y: 52.5 };
const APP_PER_FT = 10;

const SHOT_TYPES: Record<string, { zone: Zone; made: boolean }> = {
  rimMake: { zone: "rim", made: true }, rimMiss: { zone: "rim", made: false },
  midMake: { zone: "mid", made: true }, midMiss: { zone: "mid", made: false },
  threeMake: { zone: "three", made: true }, threeMiss: { zone: "three", made: false },
};

export type TallyShot = {
  source_id: string; side: "us" | "opp"; jersey: string | null; player_name: string | null;
  made: boolean; points: 2 | 3; x: number; y: number; zone: FineZone; period: number | null; clock_s: number | null;
};

/** Any play the Tally logged, in tap order. */
export type TallyPlay = {
  source_id: string; seq: number; tapped_at: string | null; side: "us" | "opp"; jersey: string | null; player_name: string | null;
  type: string; period: number | null; clock_s: number | null; x: number | null; y: number | null;
  /** The Tally's own marks: putback, liveBall, forced, unforced. */
  extra: { tags: string[] } | null;
};

export type TallyHistoryGame = {
  id: string; date: string; opponent: string; ourTeam: string; venue: string | null;
  /** Neither team is ours (a scouting game the manager tracked). */
  scouting: boolean;
  shots: TallyShot[];
  /** Every play, in the order it was tapped. */
  plays: TallyPlay[];
  /** Field goal attempts the manager logged without tapping a spot. */
  unlocated: { us: number; opp: number };
  totals: Record<"us" | "opp", { fgm: number; fga: number; fg3m: number; fg3a: number }>;
};

type RawEvent = {
  id: string; type: string; team: number; player: string | null; playerLabel?: string; time?: string;
  half?: number; remainingMs?: number; tags?: string[]; location?: { x: number; y: number } | null;
};
type RawGame = {
  id: string; teams: { name: string; players: { id: string; number: string; name?: string }[] }[];
  events: RawEvent[]; team?: number; match?: { date?: string; ownTeam?: number; venue?: string; season?: string };
};

export function isTallyHistory(json: unknown): boolean {
  return !!json && typeof json === "object" && (json as { format?: string }).format === "tiger-tally-history"
    && Array.isArray((json as { games?: unknown }).games);
}

/**
 * The fine zone for a tapped spot, kept consistent with the button the manager pressed
 * (a "3PT" tap just inside the arc is still a three, a "rim/paint" tap a step outside the
 * lane is still a rim/paint shot). The spot itself is kept exactly as tapped.
 */
export function fineZoneFor(zone: Zone, x: number, y: number): FineZone {
  const spot = zoneOf(x, y);
  if (FINE_TO_ZONE[spot] === zone) return spot;
  if (zone === "three") {
    if (y <= 3) return "corner3";
    return Math.abs((Math.atan2(x, y) * 180) / Math.PI) < 22.5 ? "top3" : "wing3";
  }
  if (zone === "rim") return Math.hypot(x, y) <= 4 ? "rim" : "paint";
  return "midrange";
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The same game with the two sides swapped. */
export function flipTallyGame(g: TallyHistoryGame): TallyHistoryGame {
  const other = (s: "us" | "opp") => (s === "us" ? "opp" as const : "us" as const);
  return {
    ...g, opponent: g.ourTeam, ourTeam: g.opponent,
    venue: g.venue === "home" ? "away" : g.venue === "away" ? "home" : g.venue,
    shots: g.shots.map((s) => ({ ...s, side: other(s.side) })), plays: g.plays.map((p) => ({ ...p, side: other(p.side) })),
    unlocated: { us: g.unlocated.opp, opp: g.unlocated.us }, totals: { us: g.totals.opp, opp: g.totals.us },
  };
}

/** Our team is "Tigers" (or the name given); the file also names it in match.ownTeam. */
export function parseTallyHistory(json: unknown, ourNames: string[] = ["tigers", "mercedes"]): TallyHistoryGame[] {
  if (!isTallyHistory(json)) throw new Error("Not a Tiger Tally history file.");
  const ours = ourNames.map((n) => n.toLowerCase()).filter(Boolean);
  const isOurs = (name: string) => ours.some((n) => name.toLowerCase().includes(n));
  const out: TallyHistoryGame[] = [];
  for (const g of (json as { games: RawGame[] }).games) {
    if (!g?.teams || g.teams.length < 2 || !Array.isArray(g.events)) continue;
    const names = g.teams.map((t) => t.name ?? "");
    let us = names.findIndex(isOurs);
    const scouting = us < 0;
    if (us < 0) us = g.match?.ownTeam ?? g.team ?? 0;
    const opp = us === 0 ? 1 : 0;
    const roster = g.teams.map((t) => new Map((t.players ?? []).map((p) => [p.id, p])));
    const game: TallyHistoryGame = {
      id: g.id, date: g.match?.date ?? "", opponent: names[opp], ourTeam: names[us], venue: g.match?.venue ?? null,
      scouting, shots: [], plays: [], unlocated: { us: 0, opp: 0 },
      totals: { us: { fgm: 0, fga: 0, fg3m: 0, fg3a: 0 }, opp: { fgm: 0, fga: 0, fg3m: 0, fg3a: 0 } },
    };
    g.events.forEach((e, seq) => {
      if (e.team !== 0 && e.team !== 1) return;
      const p = e.player ? roster[e.team].get(e.player) : undefined;
      const loc = e.location && Number.isFinite(e.location.x) && Number.isFinite(e.location.y) ? e.location : null;
      game.plays.push({
        source_id: e.id, seq, tapped_at: e.time ?? null, side: e.team === us ? "us" : "opp",
        jersey: p?.number ?? e.player ?? null, player_name: p?.name ?? null, type: e.type, period: e.half ?? null,
        clock_s: e.remainingMs != null ? Math.round(e.remainingMs / 1000) : null,
        x: loc ? round1((loc.x - APP_RIM.x) / APP_PER_FT) : null, y: loc ? round1((loc.y - APP_RIM.y) / APP_PER_FT) : null,
        extra: e.tags?.length ? { tags: e.tags } : null,
      });
    });
    for (const e of g.events) {
      const t = SHOT_TYPES[e.type];
      if (!t || (e.team !== 0 && e.team !== 1)) continue;
      const side = e.team === us ? "us" : "opp";
      const tot = game.totals[side];
      tot.fga++; if (t.made) tot.fgm++;
      if (t.zone === "three") { tot.fg3a++; if (t.made) tot.fg3m++; }
      const loc = e.location;
      if (!loc || !Number.isFinite(loc.x) || !Number.isFinite(loc.y)) { game.unlocated[side]++; continue; }
      const x = round1((loc.x - APP_RIM.x) / APP_PER_FT);
      const y = round1((loc.y - APP_RIM.y) / APP_PER_FT);
      const p = e.player ? roster[e.team].get(e.player) : undefined;
      game.shots.push({
        source_id: e.id, side, jersey: p?.number ?? e.player ?? null, player_name: p?.name ?? null,
        made: t.made, points: t.zone === "three" ? 3 : 2,
        x: Math.max(-COURT.halfWidth, Math.min(COURT.halfWidth, x)),
        y: Math.max(COURT.baselineY, Math.min(COURT.halfCourtY, y)),
        zone: fineZoneFor(t.zone, x, y), period: e.half ?? null,
        clock_s: e.remainingMs != null ? Math.round(e.remainingMs / 1000) : null,
      });
    }
    out.push(game);
  }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/\b(high|hs|school|varsity|jv)\b/g, "");

/** The same name, give or take "High", punctuation and word order ("Brownsville Jubilee", "Jubilee-Brownsville"). */
export const exactTeam = (a: string, b: string) => {
  const words = (s: string) => plain(s).split(/[^a-z]+/).filter(Boolean).sort().join(" ");
  const run = (s: string) => plain(s).replace(/[^a-z]/g, "");
  return !!run(a) && (run(a) === run(b) || words(a) === words(b));
};

/** Likely the same team: also one name that starts the other. Only for suggestions, since "Weslaco" also starts "Weslaco East". */
export const sameTeam = (a: string, b: string) => {
  if (exactTeam(a, b)) return true;
  const x = plain(a).replace(/[^a-z]/g, ""), y = plain(b).replace(/[^a-z]/g, "");
  // A short code like "MCA" (Macedonia) must not match "McAllen".
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length >= 5 && long.startsWith(short);
};

/**
 * The game in a history file that is this one, with its sides the way the app has them. Importing replaces
 * the game's shots and plays, so it takes the same teams on the same date and only one such game; anything
 * less is refused with the reason.
 */
export function historyGameFor(all: TallyHistoryGame[], game: { game_date: string; opponent: string; kind?: string; other_team?: string | null }): TallyHistoryGame {
  const scouting = game.kind === "scouting";
  const name = `${game.other_team || (scouting ? "the other team" : "Tigers")} vs ${game.opponent}`;
  const teams = all.filter((g) => g.scouting === scouting).flatMap((g) => (scouting ? [g, flipTallyGame(g)] : [g]))
    .filter((g) => exactTeam(g.opponent, game.opponent) && (!scouting || !game.other_team || exactTeam(g.ourTeam, game.other_team)));
  const fits = teams.filter((g) => g.date === game.game_date);
  if (fits.length === 1) return fits[0];
  if (fits.length > 1) throw new Error(`it has ${fits.length} games that fit ${name} on ${game.game_date}, so nothing was picked. Use the Import page and choose there.`);
  const dates = [...new Set(teams.map((g) => g.date || "no date"))];
  throw new Error(`it has no game ${name} on ${game.game_date}.${dates.length ? ` It has the same teams on ${dates.join(", ")}. If one of those is this game, open the file on the Import page and change its date there.` : ""}`);
}
