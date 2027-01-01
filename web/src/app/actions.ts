"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import { seasonFor } from "@/lib/season";

async function coach() {
  const s = await getSession();
  if (!s.user) redirect("/login");
  if (!s.team || s.role !== "coach") throw new Error("Only coaches can change this.");
  return s as typeof s & { team: NonNullable<typeof s.team> };
}

export async function createTeam(formData: FormData) {
  const { supabase, user } = await getSession();
  if (!user) redirect("/login");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Team name is required.");
  const { error } = await supabase.rpc("create_team", { team_name: name, short: String(formData.get("short") ?? "") || null });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect("/");
}

export async function createGame(formData: FormData) {
  const { supabase, team } = await coach();
  const date = String(formData.get("game_date"));
  const score = (k: string) => { const v = String(formData.get(k) ?? "").trim(); return v === "" ? null : Number(v); };
  const kind = String(formData.get("kind") || "game");
  const scouting = kind === "scouting";
  // The form asks where the scouted team played; like every game, the saved location is the other side's.
  const where = String(formData.get("location") || "home");
  const location = scouting ? ({ home: "away", away: "home" }[where] ?? where) : where;
  const { data, error } = await supabase.from("games").insert({
    team_id: team.id,
    season: seasonFor(date),
    game_date: date,
    opponent: String(formData.get("opponent")).trim(),
    location,
    kind,
    ...(scouting ? { other_team: String(formData.get("other_team") ?? "").trim() || null } : {}),
    our_score: score("our_score"),
    opp_score: score("opp_score"),
    notes: String(formData.get("notes") ?? "") || null,
  }).select("id").single();
  if (error) throw new Error(/other_team/.test(error.message)
    ? "Scouting games need migration 20261225010000_scouting_games.sql: run it in the Supabase SQL Editor, then try again." : error.message);
  revalidatePath("/");
  redirect(`/games/${data.id}`);
}

export async function deleteGame(formData: FormData) {
  const { supabase } = await coach();
  const id = String(formData.get("id"));
  const { error } = await supabase.from("games").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect("/scouting");
}

/** Only ever back to home or a page of the scout room. */
const roomPage = (v: FormDataEntryValue | null) => (/^\/(scouting(\/[\w-]+(\?games=all)?)?)?$/.test(String(v)) ? String(v) : "/scouting");

/** The day we play a team we scout. It takes the place of the one saved before. */
export async function setNextGame(formData: FormData) {
  const { supabase, team } = await coach();
  const date = String(formData.get("game_date")), old = String(formData.get("old") ?? "");
  const { error } = await supabase.from("games").insert({
    team_id: team.id, season: seasonFor(date), game_date: date, opponent: String(formData.get("opponent")).trim(), location: String(formData.get("location") || "home"), kind: "game",
  });
  if (error) throw new Error(error.message);
  if (old) await removeUpcoming(old);
  revalidatePath("/", "layout");
  redirect(roomPage(formData.get("back")));
}

export async function clearNextGame(formData: FormData) {
  await removeUpcoming(String(formData.get("id")));
  revalidatePath("/", "layout");
  redirect(roomPage(formData.get("back")));
}

/** Removes a date we saved, never a game with film, a score or clips. */
async function removeUpcoming(id: string) {
  const { supabase, team } = await coach();
  const { count } = await supabase.from("events").select("id", { count: "exact", head: true }).eq("game_id", id);
  if (count !== 0) return;
  const { error } = await supabase.from("games").delete().eq("id", id).eq("team_id", team.id).eq("kind", "game").is("our_score", null).is("opp_score", null).is("film_source", null);
  if (error) throw new Error(error.message);
}

export async function createPlaylist(formData: FormData) {
  const { supabase, team } = await coach();
  const { data, error } = await supabase.from("playlists").insert({
    team_id: team.id,
    name: String(formData.get("name")).trim(),
    description: String(formData.get("description") ?? "") || null,
  }).select("id").single();
  if (error) throw new Error(error.message);
  revalidatePath("/playlists");
  redirect(`/playlists/${data.id}`);
}
