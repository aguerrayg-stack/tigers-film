import type { SupabaseClient } from "@supabase/supabase-js";
import type { TallyPlay, TallyShot } from "./tallyHistory";
import { hudlShotRows, type HudlShotDoc } from "./hudlShots";

/**
 * Replace a game's Tiger Tally shot spots and play log with this one's. The database does it in one
 * step: when any of it can't be saved, the game keeps everything it had.
 */
export async function saveTallyGame(supabase: SupabaseClient, gameId: string, g: { shots: TallyShot[]; plays: TallyPlay[] }) {
  const { data, error } = await supabase.rpc("save_tally_game", { p_game: gameId, p_shots: g.shots, p_plays: g.plays });
  if (error) {
    throw error.code === "PGRST202" || error.code === "42883"
      ? new Error("Nothing was changed. The database needs one more step first: run migration 20261231000000_save_tally_game.sql in the Supabase SQL Editor, then import again.")
      : new Error(`Nothing was changed: ${error.message}`);
  }
  return data as { shots: number; plays: number };
}

/** Replace one side of a game's Hudl zone shots with this chart's. Returns how many attempts were saved. */
export async function saveHudlShots(supabase: SupabaseClient, gameId: string, side: "us" | "opp", doc: HudlShotDoc) {
  const del = await supabase.from("shots").delete().eq("game_id", gameId).eq("source", "hudl").eq("side", side);
  if (del.error) throw missingTable(del.error);
  const rows = hudlShotRows(doc, side).map((r) => ({ game_id: gameId, source: "hudl", ...r }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("shots").insert(rows.slice(i, i + 500));
    if (error) throw missingTable(error);
  }
  return rows.length;
}

function missingTable(e: { message: string; code?: string }) {
  return /relation .*shots.* does not exist|Could not find the table/i.test(e.message) || e.code === "42P01" || e.code === "PGRST205"
    ? new Error("The shots table isn't in the database yet: run migration 20261218040000_shot_locations.sql in the Supabase SQL Editor, then import again.")
    : e;
}
