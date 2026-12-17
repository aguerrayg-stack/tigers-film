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
  const { data, error } = await supabase.from("games").insert({
    team_id: team.id,
    season: seasonFor(date),
    game_date: date,
    opponent: String(formData.get("opponent")).trim(),
    location: String(formData.get("location") || "home"),
    kind: String(formData.get("kind") || "game"),
    our_score: score("our_score"),
    opp_score: score("opp_score"),
    notes: String(formData.get("notes") ?? "") || null,
  }).select("id").single();
  if (error) throw new Error(error.message);
  revalidatePath("/");
  redirect(`/games/${data.id}`);
}

export async function deleteGame(formData: FormData) {
  const { supabase } = await coach();
  const id = String(formData.get("id"));
  const { error } = await supabase.from("games").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/");
  redirect("/");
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
