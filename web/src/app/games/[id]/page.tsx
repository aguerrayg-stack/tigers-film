import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import type { ClipEvent, EngineFile, EngineJob, Game, OppPlayer, StatLine } from "@/lib/types";
import type { TagRow } from "@/lib/playTags";
import { deleteGame } from "../../actions";
import FilmPanel from "@/components/FilmPanel";
import TallyImport from "@/components/TallyImport";
import BoxScore, { TeamCompare } from "@/components/BoxScore";
import ClipBoard from "@/components/ClipBoard";
import Lineups from "@/components/Lineups";
import { fillPeriods } from "@/lib/scorers";
import MadeBaskets from "@/components/MadeBaskets";
import GameShotsSection from "@/components/GameShotsSection";
import OpponentRoster from "@/components/OpponentRoster";
import PlayTypes from "@/components/PlayTypes";
import type { TallyReport } from "@/lib/tally";
import type { TallyEventRow } from "@/lib/tallyMatch";

const TABS = [
  ["overview", "Overview"], ["plays", "Play types"], ["film", "Film & clips"], ["box", "Box score"], ["shots", "Shot chart"],
] as const;
type Tab = (typeof TABS)[number][0];

export default async function GamePage({ params, searchParams }: PageProps<"/games/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as Tab) : "overview";
  const { supabase, team, role } = await getSession();
  if (!team) notFound();

  const [{ data: game }, { data: stats }, { data: events }, { data: files }, { data: beats }, { data: playlists }, { data: imports }, { data: jobs }, { data: tallyPlays }, { data: hudlMakes }, { data: tagRows }, { data: ownTags }] =
    await Promise.all([
      supabase.from("games").select("*").eq("id", id).maybeSingle(),
      supabase.from("player_game_stats").select("*").eq("game_id", id),
      supabase.from("events").select("*").eq("game_id", id).order("t_start_s"),
      supabase.from("engine_files").select("*").eq("team_id", team.id).eq("missing", false).order("seen_at", { ascending: false }),
      supabase.from("engine_heartbeats").select("host, seen_at, version").eq("team_id", team.id),
      supabase.from("playlists").select("id, name").eq("team_id", team.id).order("created_at", { ascending: false }),
      supabase.from("tally_imports").select("id, file_name, kind, row_count, imported_at").eq("game_id", id).order("imported_at", { ascending: false }),
      supabase.from("engine_jobs").select("id, kind, status, progress, message, created_at").eq("game_id", id).in("kind", ["find_makes", "read_scorers"])
        .order("created_at", { ascending: false }).limit(20),
      // Missing until migration 20261218050000 is run; the page works without it.
      supabase.from("tally_events").select("source_id, seq, tapped_at, side, jersey, player_name, type, period, x, y, clock_s, extra").eq("game_id", id).order("seq"),
      supabase.from("shots").select("jersey, points").eq("game_id", id).eq("source", "hudl").eq("side", "us").eq("made", true),
      supabase.from("event_tags").select("event_id, tag, value, source, events!inner(game_id)").eq("events.game_id", id),
      // Tags the staff made up in any game, so they can be used again here. Ids are random, so past the row limit this is a fair sample.
      supabase.from("event_tags").select("tag").like("tag", "custom:%").order("id"),
    ]);
  const teamTags = (ownTags ?? []).map((t) => t.tag as string);
  if (!game) notFound();
  const g = game as Game;
  // Scouting film: "opp" is the team being scouted and "us" is whoever they played.
  const scouting = g.kind === "scouting";
  const { data: oppPlayers } = await supabase.from("players").select("id, jersey_number, name")
    .eq("team_id", team.id).eq("season", g.season).eq("is_opponent", true).eq("opponent_name", g.opponent);
  const oppRoster = ((oppPlayers ?? []) as OppPlayer[]).sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
  const lastBox = (imports ?? []).find((i) => i.kind === "box_csv");
  const { data: boxImport } = lastBox && tab === "box"
    ? await supabase.from("tally_imports").select("raw").eq("id", lastBox.id).single()
    : { data: null };
  const report = (boxImport?.raw && "sections" in boxImport.raw ? boxImport.raw : null) as TallyReport | null;
  const isCoach = role === "coach";
  const lines = (stats ?? []) as StatLine[];
  const all = fillPeriods((events ?? []) as ClipEvent[]);
  const auto = all.filter((e) => e.source === "auto");
  const coachClips = all.filter((e) => e.source !== "auto");
  const ourName = scouting ? g.other_team || "Other team" : team.short_name || team.name;
  const hasFilm = !!g.film_source;
  const hasTally = lines.length > 0;
  const setupDone = hasFilm && (hasTally || scouting);
  const href = (t: Tab) => (t === "overview" ? `/games/${g.id}` : `/games/${g.id}?tab=${t}`);

  const filmPanel = <FilmPanel game={g} files={(files ?? []) as EngineFile[]} beats={beats ?? []} isCoach={isCoach} />;
  const rosterPanel = <OpponentRoster game={g} players={oppRoster} isCoach={isCoach} />;
  const tallyPanel = <TallyImport game={g} imports={imports ?? []} isCoach={isCoach} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Link href="/" className="eyebrow hover:underline">← Games</Link>
          <h1 className="text-3xl font-bold">{scouting ? <>{g.opponent} <span className="font-normal text-white/50">vs {ourName}</span></> : <>{g.location === "away" ? "@ " : "vs "}{g.opponent}</>}</h1>
          <p className="font-mono text-sm text-white/55">{g.game_date}{g.kind !== "game" ? ` · ${scouting ? "scouting film" : g.kind}` : ""}</p>
        </div>
        {scouting && g.our_score != null && g.opp_score != null && (
          <span className="rounded-lg bg-white/5 px-3 py-1 font-mono text-xl font-bold tabular-nums">{g.opp_score}-{g.our_score}</span>
        )}
        {!scouting && g.our_score != null && g.opp_score != null && (
          <span className={`rounded-lg px-3 py-1 font-mono text-xl font-bold tabular-nums ${
            g.our_score > g.opp_score ? "bg-win/15 text-win" : g.our_score < g.opp_score ? "bg-loss/15 text-loss" : "bg-white/5"}`}>
            {g.our_score > g.opp_score ? "W" : g.our_score < g.opp_score ? "L" : "T"} {g.our_score}-{g.opp_score}
          </span>
        )}
        {isCoach && (
          <form action={deleteGame} className="ml-auto">
            <input type="hidden" name="id" value={g.id} />
            <button className="muted hover:text-red-400">Delete game</button>
          </form>
        )}
      </div>

      <nav className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1 text-sm" aria-label="Game sections">
        {TABS.map(([k, label]) => (
          <Link key={k} href={href(k)} scroll={false} aria-current={tab === k ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 whitespace-nowrap transition ${
              tab === k ? "border-accent font-semibold text-accent" : "border-transparent text-white/60 hover:text-white"}`}>
            {label}
          </Link>
        ))}
        {tab === "shots" && <Link href="/shots" className="ml-auto self-center px-2 whitespace-nowrap text-white/60 hover:text-white">Season shot charts →</Link>}
      </nav>

      {tab === "overview" && (
        <>
          {setupDone ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel/60 px-4 py-2.5 text-sm">
              <span className="chip border-win/30 text-win">Film ✓</span>
              {hasTally && <span className="chip border-win/30 text-win">Tally ✓</span>}
              <span className="muted">{coachClips.length} coach clips · {auto.length} made baskets found</span>
              <Link href={href("film")} className="ml-auto text-accent hover:underline">{scouting ? "Manage film" : "Manage film & Tally"} →</Link>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">{filmPanel}{scouting ? rosterPanel : tallyPanel}</div>
          )}
          {hasTally && <TeamCompare stats={lines} ourName={ourName} opponent={g.opponent} />}
          <MadeBaskets game={g} events={auto} stats={lines} job={(jobs?.find((j) => j.kind === "find_makes") ?? null) as EngineJob | null}
            readJob={(jobs?.find((j) => j.kind === "read_scorers") ?? null) as EngineJob | null}
            ourName={ourName} isCoach={isCoach} plays={(tallyPlays ?? []) as TallyEventRow[]} hudl={hudlMakes ?? []}
            oppRoster={oppRoster} tagRows={(tagRows ?? []) as TagRow[]} teamTags={teamTags} />
          {scouting && setupDone && rosterPanel}
        </>
      )}

      {tab === "plays" && (
        <PlayTypes game={g} events={auto} plays={(tallyPlays ?? []) as TallyEventRow[]} tagRows={(tagRows ?? []) as TagRow[]} teamTags={teamTags}
          ourName={ourName} isCoach={isCoach} />
      )}

      {tab === "film" && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">{filmPanel}{scouting ? rosterPanel : tallyPanel}</div>
          {scouting ? tallyPanel : rosterPanel}
          <ClipBoard game={g} events={coachClips} playlists={playlists ?? []} isCoach={isCoach} />
        </>
      )}

      {tab === "box" && (
        <>
          {hasTally && <TeamCompare stats={lines} ourName={ourName} opponent={g.opponent} />}
          <BoxScore game={g} stats={lines} />
          <Lineups report={report} />
        </>
      )}

      {tab === "shots" && (
        <>
          <GameShotsSection supabase={supabase} game={g} stats={lines} ourName={ourName} isCoach={isCoach} />
        </>
      )}
    </div>
  );
}
