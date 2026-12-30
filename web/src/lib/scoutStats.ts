import type { SupabaseClient } from "@supabase/supabase-js";
import { filmZoneShots, fromFilmOnly, zoneCoverage } from "./filmZones";
import { scoresOf } from "./gameStats";
import { fillPeriods } from "./scorers";
import type { LocShot } from "./shots";
import type { TallyEventRow } from "./tallyMatch";
import type { ClipEvent } from "./types";

type GameScore = { id: string; our_score: number | null; opp_score: number | null };

/** Scores and shot zones of a scouted team (the "opp" side) across some games, from the film or the Tally. */
export async function loadScoutStats(supabase: SupabaseClient, games: GameScore[]) {
  const per = await Promise.all(games.map(async (g) => {
    const [{ data: events }, { data: plays }, { data: spots }] = await Promise.all([
      supabase.from("events").select("*").eq("game_id", g.id).in("type", ["made_fg", "ft_made", "missed_fg"]).order("t_start_s"),
      supabase.from("tally_events").select("source_id, seq, tapped_at, side, jersey, player_name, type, period, x, y, clock_s, extra").eq("game_id", g.id).order("seq"),
      supabase.from("shots").select("*").eq("game_id", g.id).eq("side", "opp"),
    ]);
    const clips = fillPeriods((events ?? []) as ClipEvent[]), rows = (spots ?? []) as LocShot[];
    const tally = rows.filter((s) => s.source !== "hudl"), film = filmZoneShots(clips, "opp"), cover = zoneCoverage(clips, "opp");
    const placed = tally.length ? tally : rows.length ? rows : film;
    return { scores: scoresOf(g, clips, (plays ?? []) as TallyEventRow[]).scores, shots: placed, cover, makesOnly: placed === film && !cover.percentOk, read: placed === film ? fromFilmOnly(clips, "opp") : 0 };
  }));
  const makesOnly = per.some((p) => p.makesOnly && p.shots.length > 0);
  const film = per.filter((p) => p.makesOnly);
  return {
    scores: per.flatMap((p) => p.scores), makesOnly,
    shots: per.flatMap((p) => p.shots).filter((s) => !makesOnly || s.made),
    /** Zones the Mac read off the film that nobody has checked. */
    readByFilm: per.reduce((n, p) => n + p.read, 0),
    /** Made field goals still without a zone, on games with no other source. */
    noZone: film.reduce((n, p) => n + p.cover.makes - p.cover.makesPlaced, 0),
    made: film.reduce((n, p) => n + p.cover.makes, 0),
  };
}
