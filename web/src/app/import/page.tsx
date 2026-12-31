import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import BulkImport, { type ExistingGame } from "@/components/BulkImport";

export const metadata = { title: "Import" };

export default async function ImportPage() {
  const { supabase, team, role } = await getSession();
  if (!team) notFound();
  if (role !== "coach") return <p className="card muted">Only coaches can import stats.</p>;
  const [{ data }, { data: roster }, { data: lines }] = await Promise.all([
    supabase.from("games").select("id, team_id, season, game_date, opponent, our_score, kind, other_team, player_game_stats(count)")
      .eq("team_id", team.id).order("game_date"),
    supabase.from("players").select("name").eq("team_id", team.id).eq("is_opponent", false),
    supabase.from("player_game_stats").select("name, games!inner(team_id)").eq("side", "us").eq("games.team_id", team.id).limit(1000),
  ]);
  // Names we know are ours, so a one-team Hudl file can be told apart from the opponent's.
  const ourPlayerNames = [...new Set([...(roster ?? []), ...(lines ?? [])].map((r) => r.name as string | null).filter((n): n is string => !!n && n !== "Team"))];
  const games: ExistingGame[] = (data ?? []).map(({ player_game_stats, ...g }) => ({
    ...g, has_tally: ((player_game_stats as unknown as { count: number }[])[0]?.count ?? 0) > 0,
  }));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Import stats for several games</h1>
        <p className="muted">
          Pick as many files as you like: Tiger Tally CSVs, Hudl stats CSVs (Reports, Stats, Group by Athlete, Totals, Export)
          and Hudl shot chart PDFs (Reports, Shot Chart, Group by Athlete, Print, Save as PDF). Each file is matched to a game by
          its date and opponent; games that aren&apos;t in the app yet are created. Hudl files don&apos;t say which team they are
          for, so check &ldquo;Stats for&rdquo; on each one, then import. A &ldquo;Hudl made baskets&rdquo;
          file adds every basket at its film time, for games whose scoreboard your Mac can&apos;t read.
        </p>
      </div>
      <BulkImport teamId={team.id} games={games} ourPlayerNames={ourPlayerNames} />
    </div>
  );
}
