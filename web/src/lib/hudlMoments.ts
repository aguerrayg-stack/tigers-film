import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Made baskets from Hudl's Grid (Watch > Grid), where Hudl's staff list every play with the player and
 * the film time. For film whose scoreboard the Mac can't read, this says where the baskets are, for
 * both teams. The file is ours ("hudl-moments"): Hudl has no export for this list.
 */

export type HudlMoment = {
  side: "us" | "opp"; points: 1 | 2 | 3; jersey: string | null; player: string | null;
  period: number | null; /** Where Hudl's clip starts, in film seconds. */ video_s: number;
  score_us: number; score_opp: number;
};
export type HudlMoments = { format: "hudl-moments"; date: string; opponent: string; film_s?: number; makes: HudlMoment[] };

/** Hudl starts its clip this many seconds before the ball goes in: shortest, usual, longest. */
const TO_BASKET = [1, 4, 6.5] as const;

export function isHudlMoments(json: unknown): boolean {
  return !!json && typeof json === "object" && (json as { format?: string }).format === "hudl-moments";
}

/** Checks the running score adds up basket by basket, so a missing or doubled line can't slip in. */
export function parseHudlMoments(json: unknown): HudlMoments {
  const d = json as HudlMoments;
  if (!Array.isArray(d.makes) || !d.makes.length) throw new Error("no made baskets in this Hudl file");
  const score = { us: 0, opp: 0 };
  for (const m of d.makes) {
    if ((m.side !== "us" && m.side !== "opp") || ![1, 2, 3].includes(m.points) || !Number.isFinite(m.video_s)) throw new Error("a basket in this Hudl file is incomplete");
    score[m.side] += m.points;
    if (score.us !== m.score_us || score.opp !== m.score_opp) throw new Error(`Hudl's score doesn't add up at ${m.score_us}-${m.score_opp}`);
  }
  return d;
}

export const finalScore = (d: HudlMoments) => { const m = d.makes[d.makes.length - 1]; return `${m.score_us}-${m.score_opp}`; };

export function momentRow(gameId: string, m: HudlMoment) {
  const [soon, usual, late] = TO_BASKET;
  return {
    game_id: gameId, type: m.points === 1 ? "ft_made" : "made_fg", title: null, source: "auto", side: m.side, points: m.points, period: m.period,
    t_start_s: Math.max(0, m.video_s - (m.points === 1 ? 4 : 7)), t_event_s: m.video_s + usual, t_end_s: m.video_s + 8, clip_status: "pending",
    extra: { score_us: m.score_us, score_opp: m.score_opp, make_between: [m.video_s + soon, m.video_s + late],
      ...(m.jersey ? { hudl_jersey: m.jersey } : {}), ...(m.player ? { hudl_name: m.player } : {}) },
  };
}

/**
 * Add these baskets to a game and have the Mac cut their clips. Like "Find again", they take the place
 * of every basket found before that the coach hasn't confirmed; a confirmed one is kept instead of its twin.
 */
export async function saveHudlMoments(supabase: SupabaseClient, gameId: string, teamId: string, d: HudlMoments) {
  const { data: game, error: gameErr } = await supabase.from("games").select("film_source, film_file_id").eq("id", gameId).single();
  if (gameErr) throw gameErr;
  if (game.film_source !== "mac" || !game.film_file_id) throw new Error("Link this game's film from your Mac first (Setup tab), then import again.");
  const { data: film } = await supabase.from("engine_files").select("duration_s").eq("id", game.film_file_id).maybeSingle();
  // Hudl's times only fit the film they were made on.
  if (d.film_s && film?.duration_s && Math.abs(Number(film.duration_s) - d.film_s) > 15) throw new Error("This game's film is a different length from the one on Hudl, so Hudl's times won't fit it.");

  const { data: old, error: oldErr } = await supabase.from("events").select("id, side, points, t_event_s, confirmed_at, clip_path")
    .eq("game_id", gameId).eq("source", "auto").in("type", ["made_fg", "ft_made"]);
  if (oldErr) throw oldErr;
  const kept = (old ?? []).filter((e) => e.confirmed_at);
  const rows = d.makes.map((m) => momentRow(gameId, m))
    .filter((r) => !kept.some((k) => k.side === r.side && k.points === r.points && Math.abs(Number(k.t_event_s) - r.t_event_s) < 6));
  // Add the new ones before taking the old ones away, so a dropped connection can't leave the game empty.
  if (rows.length) {
    const { error } = await supabase.from("events").insert(rows);
    if (error) throw error;
  }
  const gone = (old ?? []).filter((e) => !e.confirmed_at);
  if (gone.length) {
    const { error } = await supabase.from("events").delete().in("id", gone.map((e) => e.id));
    if (error) throw error;
    const clips = gone.map((e) => e.clip_path).filter((p): p is string => !!p);
    if (clips.length) await supabase.storage.from("clips").remove(clips);
  }
  if (rows.length) {
    await supabase.from("games").update({ film_status: "waiting", film_message: null }).eq("id", gameId);
    const { error } = await supabase.from("engine_jobs").insert({ team_id: teamId, game_id: gameId, kind: "cut_clips" });
    if (error) throw error;
  }
  return rows.length;
}
