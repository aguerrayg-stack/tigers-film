import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import BulkImport, { type ExistingGame } from "@/components/BulkImport";

export default async function ImportPage() {
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  if (role !== "coach") return <p className="card muted">Only coaches can import stats.</p>;
  const { data } = await supabase.from("games")
    .select("id, team_id, season, game_date, opponent, our_score, player_game_stats(count)")
    .eq("team_id", team.id).order("game_date");
  const games: ExistingGame[] = (data ?? []).map(({ player_game_stats, ...g }) => ({
    ...g, has_tally: ((player_game_stats as unknown as { count: number }[])[0]?.count ?? 0) > 0,
  }));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Import stats for several games</h1>
        <p className="muted">
          Pick as many Tiger Tally CSV files as you like. Each file is matched to a game by its date and opponent;
          games that aren&apos;t in the app yet are created. Check the dates and opponents, then import.
        </p>
      </div>
      <BulkImport teamId={team.id} games={games} />
    </div>
  );
}
