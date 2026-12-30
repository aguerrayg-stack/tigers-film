import Link from "next/link";
import ScoutTabs from "@/components/ScoutTabs";
import { scoutMenu } from "@/lib/scoutRoom";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import type { ClipEvent, EngineFile, EngineJob, Game, OppPlayer, StatLine } from "@/lib/types";
import type { TagRow } from "@/lib/playTags";
import { deleteGame } from "../../actions";
import FilmPanel from "@/components/FilmPanel";
import TallyImport from "@/components/TallyImport";
import BoxScore, { TeamCompare } from "@/components/BoxScore";
import ClipBoard from "@/components/ClipBoard";
import GameVisuals from "@/components/GameVisuals";
import { scoresOf } from "@/lib/gameStats";
import Lineups from "@/components/Lineups";
import { fmtDate } from "@/lib/season";
import { fillPeriods } from "@/lib/scorers";
import MadeBaskets from "@/components/MadeBaskets";
import MissedShots from "@/components/MissedShots";
import GameShotsSection from "@/components/GameShotsSection";
import OpponentRoster from "@/components/OpponentRoster";
import PlayTypes from "@/components/PlayTypes";
import type { TallyReport } from "@/lib/tally";
import type { TallyEventRow } from "@/lib/tallyMatch";

const TABS = [["film", "Film"], ["stats", "Stats"], ["shots", "Shots"], ["setup", "Setup"]] as const;
/** Links saved before the tabs were regrouped. */
const OLD_TABS: Record<string, string> = { plays: "stats", box: "stats", overview: "film" };
type Tab = (typeof TABS)[number][0];

/** A game's film, stats, shots and setup. Our games live under Games and scouting film under Scouting, so an address on the wrong side moves over. */
export default async function GameView({ id, sp, under }: { id: string; sp: Record<string, string | string[] | undefined>; under: "games" | "scouting" }) {
  const asked = typeof sp.tab === "string" ? OLD_TABS[sp.tab] ?? sp.tab : null;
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
      supabase.from("engine_jobs").select("id, kind, status, progress, message, created_at").eq("game_id", id).in("kind", ["find_makes", "read_scorers", "find_misses"])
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
  const base = scouting ? `/scouting/${g.id}/film` : `/games/${g.id}`;
  if (scouting !== (under === "scouting")) {
    const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
    redirect(q ? `${base}?${q}` : base);
  }
  // A game with no film or baskets yet opens on Setup, where they get added.
  const tab: Tab = TABS.find(([k]) => k === asked)?.[0] ?? (events?.length ? "film" : "setup");
  const { data: oppPlayers } = await supabase.from("players").select("id, jersey_number, name")
    .eq("team_id", team.id).eq("season", g.season).eq("is_opponent", true).eq("opponent_name", g.opponent);
  const oppRoster = ((oppPlayers ?? []) as OppPlayer[]).sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
  const lastBox = (imports ?? []).find((i) => i.kind === "box_csv");
  const { data: boxImport } = lastBox && tab === "stats"
    ? await supabase.from("tally_imports").select("raw").eq("id", lastBox.id).single()
    : { data: null };
  const report = (boxImport?.raw && "sections" in boxImport.raw ? boxImport.raw : null) as TallyReport | null;
  const isCoach = role === "coach";
  const lines = (stats ?? []) as StatLine[];
  const all = fillPeriods((events ?? []) as ClipEvent[]);
  const found = all.filter((e) => e.source === "auto");
  const misses = found.filter((e) => e.type === "missed_fg" || e.type === "ft_missed");
  const auto = found.filter((e) => !misses.includes(e));
  const coachClips = all.filter((e) => e.source !== "auto");
  const ourName = scouting ? g.other_team || "Other team" : team.short_name || team.name;
  const hasFilm = !!g.film_source;
  const hasTally = lines.length > 0;
  const href = (t: Tab) => `${base}?tab=${t}`;
  const basketProps = {
    game: g, events: auto, stats: lines, ourName, isCoach, plays: (tallyPlays ?? []) as TallyEventRow[], hudl: hudlMakes ?? [],
    job: (jobs?.find((j) => j.kind === "find_makes") ?? null) as EngineJob | null,
    readJob: (jobs?.find((j) => j.kind === "read_scorers") ?? null) as EngineJob | null,
    oppRoster, tagRows: (tagRows ?? []) as TagRow[], teamTags,
  };
  const missProps = {
    game: g, events: misses, stats: lines, ourName, isCoach, oppRoster, tagRows: basketProps.tagRows, teamTags, makes: auto, plays: basketProps.plays, hasMakes: auto.length > 0,
    job: (jobs?.find((j) => j.kind === "find_misses") ?? null) as EngineJob | null,
  };
  const showMisses = sp.show === "misses" && misses.length > 0;
  const switcher = misses.length > 0 && (
    <nav className="grid grid-cols-2 gap-1 rounded-xl bg-panel p-1 text-center text-sm" aria-label="Makes or misses">
      {([["Made", auto, false], ["Missed", misses, true]] as const).map(([label, list, on]) => (
        <Link key={label} href={`${href("film")}${on ? "&show=misses" : ""}`} scroll={false} aria-current={showMisses === on ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 ${showMisses === on ? "bg-accent font-semibold text-black" : "text-white/70 hover:text-white"}`}>
          {label} <span className="tabular-nums opacity-70">{list.filter((e) => !e.extra?.rejected).length}</span>
        </Link>
      ))}
    </nav>
  );
  const has = g.our_score != null && g.opp_score != null;
  const won = has && g.our_score! > g.opp_score!, lost = has && g.our_score! < g.opp_score!;

  return (
    <div data-wide className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 lg:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 pt-3 lg:py-2.5">
          <h1 className="min-w-0 text-2xl font-bold">
            <Link href={scouting ? `/scouting/${g.id}` : "/games"} aria-label={scouting ? "Back to their players" : "Back to games"} className="mr-2 text-white/50 hover:text-accent">‹</Link>
            {scouting ? <>{g.opponent} <span className="font-normal text-white/50">vs {ourName}</span></> : <>{g.location === "away" ? "at " : "vs "}{g.opponent}</>}
          </h1>
          {has && (
            <span className={`text-xl font-bold tabular-nums ${scouting ? "" : won ? "text-win" : lost ? "text-loss" : ""}`}>
              {scouting ? `${g.opp_score}-${g.our_score}` : `${won ? "W" : lost ? "L" : "T"} ${g.our_score}-${g.opp_score}`}
            </span>
          )}
          <span className="text-sm text-white/60">{fmtDate(g.game_date)}{g.kind !== "game" ? ` · ${scouting ? "scouting film" : g.kind}` : ""}</span>
        </div>
        {scouting ? (
          <div className="pb-2 lg:ml-auto lg:py-2"><ScoutTabs items={scoutMenu({ team: g.opponent, game: g.id, all: false, scouting, isCoach })} at={tab === "film" ? (sp.watch === "scoring" ? "progression" : "tag") : tab} /></div>
        ) : (
        <nav className="flex w-full gap-1 text-[15px] lg:ml-auto lg:w-auto" aria-label="Game sections">
          {TABS.map(([k, label]) => (
            <Link key={k} href={href(k)} scroll={false} aria-current={tab === k ? "page" : undefined}
              className={`border-b-2 px-3 py-3 whitespace-nowrap transition ${
                tab === k ? "border-accent font-semibold text-white" : "border-transparent text-white/60 hover:text-white"}`}>
              {label}
            </Link>
          ))}
        </nav>
        )}
      </div>

      {tab === "film" && (
        <>
          {showMisses ? <MissedShots key="misses" {...missProps} switcher={switcher} /> : auto.length > 0 ? <MadeBaskets key={`film ${sp.watch}`} {...basketProps} switcher={switcher} openScoring={sp.watch === "scoring"} /> : (
            <section className="card space-y-2">
              <h2 className="text-lg font-semibold">No baskets yet</h2>
              <p className="muted">{hasFilm ? "The film is linked. Have your Mac find the made baskets, and they show up here." : "Link the game film first. Your Mac finds the made baskets and they show up here."}</p>
              <Link href={href("setup")} className="btn">Go to Setup</Link>
            </section>
          )}
          <ClipBoard game={g} events={coachClips} playlists={playlists ?? []} isCoach={isCoach} />
        </>
      )}

      {tab === "stats" && (
        <div className="mx-auto max-w-6xl space-y-4">
          <GameVisuals scores={scoresOf(g, auto, basketProps.plays).scores} names={{ us: ourName, opp: g.opponent }} lead={scouting ? "opp" : "us"} />
          {hasTally && <TeamCompare stats={lines} ourName={ourName} opponent={g.opponent} />}
          {(hasTally || !scouting) && <BoxScore game={g} stats={lines} />}
          <PlayTypes game={g} events={auto} plays={basketProps.plays} tagRows={basketProps.tagRows} teamTags={teamTags} ourName={ourName} isCoach={isCoach} />
          <Lineups report={report} />
        </div>
      )}

      {tab === "shots" && (
        <div className="mx-auto max-w-6xl space-y-4">
          <Link href="/shots" className="block text-right text-sm text-white/60 hover:text-white">Season shot charts →</Link>
          <GameShotsSection supabase={supabase} game={g} stats={lines} ourName={ourName} isCoach={isCoach} />
        </div>
      )}

      {tab === "setup" && (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <FilmPanel game={g} files={(files ?? []) as EngineFile[]} beats={beats ?? []} isCoach={isCoach} />
              <MadeBaskets key="setup" view="setup" {...basketProps} />
              <MissedShots key="setup-misses" view="setup" {...missProps} />
            </div>
            <div className="space-y-4">
              <TallyImport game={g} imports={imports ?? []} isCoach={isCoach} />
              <OpponentRoster game={g} players={oppRoster} isCoach={isCoach} />
            </div>
          </div>
          {isCoach && (
            <form action={deleteGame} className="text-right">
              <input type="hidden" name="id" value={g.id} />
              <input type="hidden" name="back" value={scouting ? "/scouting" : "/games"} />
              <button className="muted hover:text-red-400">Delete game</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
