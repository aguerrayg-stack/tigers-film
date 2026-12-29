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

/** Add the final score to a game that was saved without one. */
export async function saveScore(formData: FormData) {
  const { supabase } = await coach();
  const score = (k: string) => { const v = String(formData.get(k) ?? "").trim(); return /^\d{1,3}$/.test(v) ? Number(v) : null; };
  const our_score = score("our_score"), opp_score = score("opp_score");
  if (our_score == null || opp_score == null) throw new Error("Enter both scores.");
  const { error } = await supabase.from("games").update({ our_score, opp_score }).eq("id", String(formData.get("id")));
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

export async function deleteGame(formData: FormData) {
  const { supabase } = await coach();
  const id = String(formData.get("id"));
  const { error } = await supabase.from("games").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(formData.get("back") === "/scouting" ? "/scouting" : "/games");
}

export async function addPlayer(formData: FormData) {
  const { supabase, team } = await coach();
  const { error } = await supabase.from("players").insert({
    team_id: team.id,
    season: String(formData.get("season")),
    jersey_number: String(formData.get("jersey_number")).trim(),
    name: String(formData.get("name")).trim(),
    position: String(formData.get("position") ?? "") || null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/roster");
}

export async function removePlayer(formData: FormData) {
  const { supabase } = await coach();
  await supabase.from("players").delete().eq("id", String(formData.get("id")));
  revalidatePath("/roster");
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
