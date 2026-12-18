import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import type { ClipEvent, Game, StatLine } from "@/lib/types";
import GameShots from "@/components/GameShots";
import type { LocShot } from "@/lib/shots";
import { hudlShotsFromLines } from "@/lib/hudlShots";

export default async function GameShotsPage({ params }: PageProps<"/games/[id]/shots">) {
  const { id } = await params;
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  const [{ data: game }, { data: stats }, { data: events }, { data: located }] = await Promise.all([
    supabase.from("games").select("*").eq("id", id).maybeSingle(),
    supabase.from("player_game_stats").select("*").eq("game_id", id),
    supabase.from("events").select("*").eq("game_id", id).in("type", ["made_fg", "ft_made"])
      .not("confirmed_at", "is", null).order("t_start_s"),
    // Located attempts; empty (not an error page) until the shots migration has been run.
    supabase.from("shots").select("*").eq("game_id", id).order("period").order("clock_s", { ascending: false }),
  ]);
  if (!game) notFound();
  const g = game as Game;
  const rows = (located ?? []) as LocShot[];
  const lines = (stats ?? []) as StatLine[];
  // Hudl zones: saved per attempt, or (older imports) kept on the box score lines.
  let hudl = rows.filter((s) => s.source === "hudl");
  for (const side of ["us", "opp"] as const) {
    if (!hudl.some((s) => s.side === side)) hudl = [...hudl, ...hudlShotsFromLines(g.id, lines.filter((l) => l.side === side))];
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href={`/games/${g.id}`} className="muted hover:text-white">← Game</Link>
        <h1 className="text-2xl font-bold">Shot chart: {g.location === "away" ? "@ " : "vs "}{g.opponent}</h1>
        <span className="font-mono text-white/70">{g.game_date}</span>
        {g.our_score != null && <span className="font-mono text-lg">{g.our_score}-{g.opp_score}</span>}
        <Link href="/shots" className="ml-auto muted hover:text-white">Season shot charts →</Link>
      </div>
      <GameShots game={g} stats={lines} events={(events ?? []) as ClipEvent[]} located={rows.filter((s) => s.source !== "hudl")} hudl={hudl}
        ourName={team.short_name || team.name} isCoach={role === "coach"} />
    </div>
  );
}
