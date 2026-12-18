import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import type { ClipEvent, EngineFile, EngineJob, Game, StatLine } from "@/lib/types";
import { deleteGame } from "../../actions";
import FilmPanel from "@/components/FilmPanel";
import TallyImport from "@/components/TallyImport";
import BoxScore from "@/components/BoxScore";
import ClipBoard from "@/components/ClipBoard";
import Lineups from "@/components/Lineups";
import MadeBaskets from "@/components/MadeBaskets";
import type { TallyReport } from "@/lib/tally";

export default async function GamePage({ params }: PageProps<"/games/[id]">) {
  const { id } = await params;
  const { supabase, team, role } = await getSession();
  if (!team) notFound();

  const [{ data: game }, { data: stats }, { data: events }, { data: files }, { data: beats }, { data: playlists }, { data: imports }, { data: jobs }] =
    await Promise.all([
      supabase.from("games").select("*").eq("id", id).maybeSingle(),
      supabase.from("player_game_stats").select("*").eq("game_id", id),
      supabase.from("events").select("*").eq("game_id", id).order("t_start_s"),
      supabase.from("engine_files").select("*").eq("team_id", team.id).eq("missing", false).order("seen_at", { ascending: false }),
      supabase.from("engine_heartbeats").select("host, seen_at, version").eq("team_id", team.id),
      supabase.from("playlists").select("id, name").eq("team_id", team.id).order("created_at", { ascending: false }),
      supabase.from("tally_imports").select("id, file_name, kind, row_count, imported_at").eq("game_id", id).order("imported_at", { ascending: false }),
      supabase.from("engine_jobs").select("id, kind, status, progress, message, created_at").eq("game_id", id).eq("kind", "find_makes")
        .order("created_at", { ascending: false }).limit(1),
    ]);
  if (!game) notFound();
  const g = game as Game;
  const lastBox = (imports ?? []).find((i) => i.kind === "box_csv");
  const { data: boxImport } = lastBox
    ? await supabase.from("tally_imports").select("raw").eq("id", lastBox.id).single()
    : { data: null };
  const report = (boxImport?.raw && "sections" in boxImport.raw ? boxImport.raw : null) as TallyReport | null;
  const isCoach = role === "coach";
  const all = (events ?? []) as ClipEvent[];
  const auto = all.filter((e) => e.source === "auto");
  const coachClips = all.filter((e) => e.source !== "auto");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-bold">{g.location === "away" ? "@ " : "vs "}{g.opponent}</h1>
        <span className="font-mono text-white/70">{g.game_date}</span>
        {g.our_score != null && <span className="font-mono text-lg">{g.our_score}-{g.opp_score}</span>}
        <Link href={`/games/${g.id}/shots`} className="btn-ghost ml-auto">Shot chart</Link>
        {isCoach && (
          <form action={deleteGame}>
            <input type="hidden" name="id" value={g.id} />
            <button className="muted hover:text-red-400">Delete game</button>
          </form>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <FilmPanel game={g} files={(files ?? []) as EngineFile[]} beats={beats ?? []} isCoach={isCoach} />
        <TallyImport game={g} imports={imports ?? []} isCoach={isCoach} />
      </div>

      <MadeBaskets game={g} events={auto} stats={(stats ?? []) as StatLine[]} job={(jobs?.[0] ?? null) as EngineJob | null}
        ourName={team.short_name || team.name} isCoach={isCoach} />

      <ClipBoard game={g} events={coachClips} playlists={playlists ?? []} isCoach={isCoach} />

      <BoxScore game={g} stats={(stats ?? []) as StatLine[]} />

      <Lineups report={report} />
    </div>
  );
}
