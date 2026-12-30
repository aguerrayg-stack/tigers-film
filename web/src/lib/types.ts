export type Game = {
  id: string; team_id: string; season: string; game_date: string; opponent: string;
  location: string | null; kind: string; our_score: number | null; opp_score: number | null; notes: string | null;
  film_status: "none" | "waiting" | "processing" | "ready" | "error";
  film_source: "mac" | "cloud" | "youtube" | null; film_file_id: string | null; film_url: string | null;
  /** Scouting games only: who the scouted team (opponent) played. Missing until migration 20261225010000 is run. */
  other_team?: string | null;
  film_storage_path: string | null; film_duration_s: number | null; film_message: string | null;
};

export type ClipEvent = {
  id: string; game_id: string; type: string; title: string | null; note: string | null;
  t_start_s: number; t_event_s: number | null; t_end_s: number;
  period: number | null; side: "us" | "opp" | null; jersey_read: string | null; points: number | null; game_clock?: string | null;
  source: string; clip_path: string | null; clip_status: string; player_id: string | null;
  confidence?: number | null; confirmed_at?: string | null; shot_x?: number | null; shot_y?: number | null; zone?: string | null; extra?: EventExtra | null;
};

/** Facts the engine and the confirm screen keep on an event. */
export type EventExtra = {
  score_us?: number; score_opp?: number; board_hidden_s?: number;
  scorer_key?: string; scorer_label?: string;
  /** Jersey number the scoreboard's PLYR panel showed for this basket, and whether that player's points went up by exactly it. */
  board_jersey?: string; board_sure?: boolean;
  /** Who Hudl says scored, on baskets that came from Hudl's play list. */
  hudl_jersey?: string; hudl_name?: string;
  /** Jersey number read off the shooter in the film, whether the read is clear enough to fill in by itself, and which version of the reader looked. */
  film_jersey?: string; film_sure?: boolean; film_reader?: number;
  /** The coach took this scorer back, so it isn't filled in again by itself. */
  no_autofill?: boolean;
  /** What the coach said happened. ft_pair is the older name for ft_2of2. */
  play?: Play; ft_pair?: boolean;
  /** Who made the pass, or "none" when the coach looked and there was no assist. */
  assist?: { jersey: string; label: string } | "none";
  /**
   * Court zone of the shot (lib/zones.ts), and who said so: "zone" the coach (shot_x and shot_y are then only the middle of it),
   * "film" the Mac, "tally", "coach" a spot tapped on the court, or "none" when the coach cleared it.
   */
  shot_zone?: string; shot_spot_by?: "zone" | "film" | "tally" | "coach" | "none"; film_zones?: number;
  /** The part of the clip the coach kept, in film seconds. */
  trim?: { from?: number; to?: number };
  /** Coach said this clip is not a basket. Kept so it can be put back. */
  rejected?: boolean;
  /** Missed shots: free throws came right after, so there was probably a foul on it. */
  fouled?: boolean;
  /** Missed shots: the coach picked the team, so finding again keeps it. */
  side_by?: "coach";
  /** Missed shots: which team the film shows getting the rebound, when it is plain, and what the coach said. */
  film_rebound?: "off" | "def"; /** The number the film shows getting it. A suggestion until the coach taps. */ film_rebounder?: string; rebound?: { kind: "off" | "def" | "none"; jersey?: string; label?: string };
};

export type EngineJob = { id: string; kind: string; status: string; progress: number; message: string | null; created_at: string };

export type EngineFile = {
  id: string; host: string; file_name: string; size_bytes: number | null; duration_s: number | null;
  width: number | null; height: number | null; thumb_path: string | null; seen_at: string; missing: boolean;
};

/** A player on another team's roster. */
export type OppPlayer = { id: string; jersey_number: string; name: string };

export type StatLine = {
  id: string; side: "us" | "opp"; jersey_number: string | null; name: string | null; is_team_total: boolean;
  minutes: number | null; pts: number | null; fgm: number | null; fga: number | null; fg3m: number | null; fg3a: number | null;
  ftm: number | null; fta: number | null; oreb: number | null; dreb: number | null; reb: number | null;
  ast: number | null; stl: number | null; blk: number | null; tov: number | null; pf: number | null;
};

export const EVENT_LABEL: Record<string, string> = {
  made_fg: "Made FG", missed_fg: "Missed FG", ft_made: "FT made", ft_missed: "FT missed", turnover: "Turnover",
  off_rebound: "Off. rebound", def_rebound: "Def. rebound", steal: "Steal", block: "Block", foul: "Foul", coach_cut: "Coach cut",
};

export type Play = "fg" | "ft_2of2" | "ft_1of2" | "ft_1of1" | "and_one";
