import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClipEvent, Game, StatLine } from "@/lib/types";
import type { LocShot } from "@/lib/shots";
import { hudlShotsFromLines } from "@/lib/hudlShots";
import GameShots from "./GameShots";

/** Loads one game's made baskets and located shots and shows its shot charts. */
export default async function GameShotsSection({ supabase, game, stats, ourName, isCoach }: {
  supabase: SupabaseClient; game: Game; stats: StatLine[]; ourName: string; isCoach: boolean;
}) {
  const [{ data: events }, { data: located }] = await Promise.all([
    supabase.from("events").select("*").eq("game_id", game.id).in("type", ["made_fg", "ft_made"])
      .not("confirmed_at", "is", null).order("t_start_s"),
    // Located attempts; empty (not an error page) until the shots migration has been run.
    supabase.from("shots").select("*").eq("game_id", game.id).order("period").order("clock_s", { ascending: false }),
  ]);
  const rows = (located ?? []) as LocShot[];
  // Hudl zones: saved per attempt, or (older imports) kept on the box score lines.
  let hudl = rows.filter((s) => s.source === "hudl");
  for (const side of ["us", "opp"] as const) {
    if (!hudl.some((s) => s.side === side)) hudl = [...hudl, ...hudlShotsFromLines(game.id, stats.filter((l) => l.side === side))];
  }
  return (
    <GameShots game={game} stats={stats} events={(events ?? []) as ClipEvent[]} located={rows.filter((s) => s.source !== "hudl")} hudl={hudl}
      ourName={ourName} isCoach={isCoach} />
  );
}
