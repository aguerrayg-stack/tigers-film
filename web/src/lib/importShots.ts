import type { SupabaseClient } from "@supabase/supabase-js";
import type { TallyPlay, TallyShot } from "./tallyHistory";
import { hudlShotRows, type HudlShotDoc } from "./hudlShots";

/** Replace a game's Tiger Tally shot spots with these. Returns how many were saved. */
export async function saveTallyShots(supabase: SupabaseClient, gameId: string, shots: TallyShot[]) {
  const del = await supabase.from("shots").delete().eq("game_id", gameId).eq("source", "tally");
  if (del.error) throw missingTable(del.error);
  const rows = shots.map((s) => ({ game_id: gameId, source: "tally", ...s }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("shots").insert(rows.slice(i, i + 500));
    if (error) throw missingTable(error);
  }
  return rows.length;
}

/** Replace a game's Tiger Tally play-by-play with these. Returns how many were saved. */
export async function saveTallyPlays(supabase: SupabaseClient, gameId: string, plays: TallyPlay[]) {
  const del = await supabase.from("tally_events").delete().eq("game_id", gameId);
  if (del.error) throw missingPlays(del.error);
  const rows = plays.map((p) => ({ game_id: gameId, ...p }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("tally_events").insert(rows.slice(i, i + 500));
    if (error) throw missingPlays(error);
  }
  return rows.length;
}

function missingPlays(e: { message: string; code?: string }) {
  return /tally_events/i.test(e.message) && (/does not exist|Could not find the table/i.test(e.message) || e.code === "42P01" || e.code === "PGRST205")
    ? new Error("The tally_events table isn't in the database yet: run migration 20261218050000_tally_events.sql in the Supabase SQL Editor, then import again.")
    : e;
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
