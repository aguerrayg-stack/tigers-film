export type Game = {
  id: string; team_id: string; season: string; game_date: string; opponent: string;
  location: string | null; kind: string; our_score: number | null; opp_score: number | null; notes: string | null;
  film_status: "none" | "waiting" | "processing" | "ready" | "error";
  film_source: "mac" | "cloud" | "youtube" | null; film_file_id: string | null; film_url: string | null;
  film_storage_path: string | null; film_duration_s: number | null; film_message: string | null;
};

export type ClipEvent = {
  id: string; game_id: string; type: string; title: string | null; note: string | null;
  t_start_s: number; t_event_s: number | null; t_end_s: number;
  period: number | null; side: "us" | "opp" | null; jersey_read: string | null; points: number | null;
  source: string; clip_path: string | null; clip_status: string; player_id: string | null;
};

export type EngineFile = {
  id: string; host: string; file_name: string; size_bytes: number | null; duration_s: number | null;
  width: number | null; height: number | null; thumb_path: string | null; seen_at: string; missing: boolean;
};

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
