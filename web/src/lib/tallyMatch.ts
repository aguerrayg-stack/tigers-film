import type { ClipEvent, Play } from "./types";

/** One Tiger Tally play, as saved in tally_events. */
export type TallyEventRow = {
  source_id: string; seq: number; tapped_at: string | null; side: "us" | "opp"; jersey: string | null;
  player_name: string | null; type: string; period: number | null; x: number | null; y: number | null;
  clock_s?: number | null; extra?: { tags?: string[] } | null;
};

export type TallyMatch = {
  eventId: string;
  jersey: string | null; name: string | null;
  play: Play;
  /** True when the Tally and the scoreboard agree on this basket and its timing fits the rest of the game. */
  confident: boolean;
  /** Film seconds when the basket most likely went in, from the Tally tap time and the game's usual tap delay. */
  basketAt: number | null;
  spot: { x: number; y: number } | null;
  /** The Tally play that scored, when the match is confident. */
  tallyId?: string | null;
  why: string;
};

const POINTS: Record<string, number> = { rimMake: 2, midMake: 2, threeMake: 3, ftMake: 1 };
const isFg = (t: string) => t === "rimMake" || t === "midMake" || t === "threeMake";
/** How far one basket's timing may drift from the game's usual Tally-to-film offset. */
const MAX_DRIFT_S = 20;
/** The scoreboard goes up about this long after the ball goes in. */
const BOARD_LAG_S = 1.5;

/**
 * Match each made basket the engine found on the scoreboard to the Tally plays that made the
 * same points. Both lists are in game order, so the scoreboard's running score (16 to 18) points
 * at the Tally plays that took the running score from 16 to 18, whoever tapped them and whatever
 * the Tally clock said. The tap times then line the Tally up with the film.
 */
export function matchTally(events: ClipEvent[], plays: TallyEventRow[], side: "us" | "opp" = "us"): TallyMatch[] {
  const scoring = plays.filter((p) => p.side === side && POINTS[p.type]).sort((a, b) => a.seq - b.seq);
  const ranges: { a: number; b: number; p: TallyEventRow }[] = [];
  let run = 0;
  for (const p of scoring) { ranges.push({ a: run, b: run + POINTS[p.type], p }); run += POINTS[p.type]; }

  const board = events
    .filter((e) => e.source === "auto" && e.side === side && !e.extra?.rejected && (e.points ?? 0) > 0)
    .sort((x, y) => Number(x.t_event_s ?? x.t_start_s) - Number(y.t_event_s ?? y.t_start_s) || Number(x.t_end_s) - Number(y.t_end_s));

  type Draft = Omit<TallyMatch, "confident" | "basketAt" | "tallyId"> & { aligned: boolean; offset: number | null; tap: number | null; hidden: number; mainId: string | null; hudl: string | null };
  const drafts: Draft[] = [];
  let score = 0;
  for (const e of board) {
    const a = score, b = score + (e.points ?? 0);
    score = b;
    const hit = ranges.filter((r) => r.a < b && r.b > a);
    const aligned = hit.length > 0 && hit[0].a === a && hit[hit.length - 1].b === b;
    const fgs = hit.filter((r) => isFg(r.p.type));
    const shooters = new Set((fgs.length ? fgs : hit).map((r) => r.p.jersey));
    const main = (fgs[0] ?? hit[0])?.p;
    const taps = (fgs.length ? fgs : hit).map((r) => (r.p.tapped_at ? Date.parse(r.p.tapped_at) / 1000 : NaN)).filter(Number.isFinite);
    const tap = taps.length ? Math.max(...taps) : null;
    const t = Number(e.t_event_s ?? e.t_start_s);
    let play: Play = "fg";
    if (fgs.length === 1 && hit.length === 2 && hit.some((r) => r.p.type === "ftMake")) play = "and_one";
    else if (!fgs.length && hit.length) {
      if (e.points === 2) play = "ft_2of2";
      else {
        const make = hit[0].p;
        const missed = plays.some((p) => p.side === side && p.type === "ftMiss" && p.jersey === make.jersey && Math.abs(p.seq - make.seq) <= 3);
        play = missed ? "ft_1of2" : "ft_1of1";
      }
    }
    const fg = fgs[0]?.p;
    drafts.push({
      eventId: e.id, jersey: main?.jersey ?? null, name: main?.player_name ?? null, play,
      spot: fg && fg.x != null && fg.y != null ? { x: Number(fg.x), y: Number(fg.y) } : null,
      aligned: aligned && shooters.size === 1 && fgs.length <= 1,
      offset: tap != null ? tap - t : null, tap, hidden: Number(e.extra?.board_hidden_s ?? 0), mainId: main?.source_id ?? null, hudl: e.extra?.hudl_jersey ?? null,
      why: !hit.length ? "The Tally has no basket for this score."
        : !aligned ? "The Tally's running score doesn't line up here."
        : shooters.size > 1 ? "The Tally has two different scorers in this clip."
        : fgs.length > 1 ? "The Tally has two baskets in this clip." : "",
    });
  }

  const offs = drafts.filter((d) => d.aligned && d.offset != null).map((d) => d.offset!).sort((x, y) => x - y);
  const median = offs.length ? offs[Math.floor(offs.length / 2)] : null;
  return drafts.map(({ aligned, offset, tap, hidden, mainId, hudl, ...d }) => {
    // While the scoreboard was dark the change shows up late, so the tap can be that much earlier.
    const drift = median != null && offset != null ? offset - median : null;
    // Hudl film has the dead time cut out, so tap times can't line up with it. There, Hudl naming the
    // same player (or the Tally not tracking who) backs up the running score instead.
    const fits = hudl ? !d.jersey || d.jersey === hudl
      : drift != null && drift <= MAX_DRIFT_S && drift >= -(MAX_DRIFT_S + hidden);
    return {
      ...d,
      confident: aligned && fits,
      tallyId: aligned && fits ? mainId : null,
      basketAt: !hudl && median != null && tap != null ? tap - median - BOARD_LAG_S : null,
      why: d.why || (fits ? "" : "The Tally tap time is far from the scoreboard change."),
    };
  });
}
