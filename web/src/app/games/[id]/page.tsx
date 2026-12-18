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
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Link href="/" className="eyebrow hover:underline">← Games</Link>
          <h1 className="text-3xl font-bold">{g.location === "away" ? "@ " : "vs "}{g.opponent}</h1>
          <p className="font-mono text-sm text-white/55">{g.game_date}{g.kind !== "game" ? ` · ${g.kind}` : ""}</p>
        </div>
        {g.our_score != null && g.opp_score != null && (
          <span className={`rounded-lg px-3 py-1 font-mono text-xl font-bold tabular-nums ${
            g.our_score > g.opp_score ? "bg-win/15 text-win" : g.our_score < g.opp_score ? "bg-loss/15 text-loss" : "bg-white/5"}`}>
            {g.our_score > g.opp_score ? "W" : g.our_score < g.opp_score ? "L" : "T"} {g.our_score}-{g.opp_score}
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Link href={`/games/${g.id}/shots`} className="btn">Shot chart</Link>
          {isCoach && (
            <form action={deleteGame}>
              <input type="hidden" name="id" value={g.id} />
              <button className="muted hover:text-red-400">Delete game</button>
            </form>
          )}
        </div>
      </div>

      <nav className="z-20 md:sticky md:top-[3.4rem] -mx-1 flex gap-1 overflow-x-auto rounded-xl border border-line bg-background/80 p-1 text-sm backdrop-blur-md">
        {[["#setup", "Film & Tally"], ["#made-baskets", "Made baskets"], ["#clips", "Coach clips"], ["#box-score", "Box score"], ...(report?.sections?.["LINEUP REVIEW"] ? [["#lineups", "Lineups"]] : [])].map(([href, label]) => (
          <a key={href} href={href} className="nav-link">{label}</a>
        ))}
      </nav>

      <div id="setup" className="grid gap-4 lg:grid-cols-2">
        <FilmPanel game={g} files={(files ?? []) as EngineFile[]} beats={beats ?? []} isCoach={isCoach} />
        <TallyImport game={g} imports={imports ?? []} isCoach={isCoach} />
      </div>

      <div id="made-baskets"><MadeBaskets game={g} events={auto} stats={(stats ?? []) as StatLine[]} job={(jobs?.[0] ?? null) as EngineJob | null}
        ourName={team.short_name || team.name} isCoach={isCoach} /></div>

      <div id="clips"><ClipBoard game={g} events={coachClips} playlists={playlists ?? []} isCoach={isCoach} /></div>

      <div id="box-score"><BoxScore game={g} stats={(stats ?? []) as StatLine[]} /></div>

      <div id="lineups"><Lineups report={report} /></div>
    </div>
  );
}
