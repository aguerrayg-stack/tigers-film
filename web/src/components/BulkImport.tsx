"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { seasonFor } from "@/lib/season";
import { FIELD_LABELS, STAT_FIELDS, guessColumnMap, parseCsv, sideTotals, toStatRows, type ParsedRow, type StatField, type TallyReport } from "@/lib/tally";
import { dateFromFileName, gameFromMeta, saveBoxScore, saveHudlZones } from "@/lib/importTally";
import { docFromHudlZones, isHudlZonesJson, readHudlShotPdf, type HudlShotDoc } from "@/lib/hudlShots";
import { exactTeam, flipTallyGame, isTallyHistory, parseTallyHistory, sameTeam, type TallyHistoryGame } from "@/lib/tallyHistory";
import { finalScore, isHudlMoments, parseHudlMoments, saveHudlMoments, type HudlMoments } from "@/lib/hudlMoments";
import { saveHudlShots, saveTallyGame } from "@/lib/importShots";

const OUR_NAMES = ["mercedes", "tigers"];

/** A file we recognise but don't import yet; listed as skipped rather than as a problem. */
class NotYet extends Error {}

export type ExistingGame = { id: string; team_id: string; season: string; game_date: string; opponent: string; our_score: number | null; kind: string; other_team?: string | null; has_tally: boolean };

/** Which team's stats a file holds. Hudl often exports one team per file. */
type Teams = "both" | "us" | "opp";

type Item = {
  key: string; file: File; kind: "box" | "shots" | "locs" | "makes"; shots: HudlShotDoc | null; locs: TallyHistoryGame | null; makes: HudlMoments | null; report: TallyReport | null; rawRows: Record<string, string>[]; headers: string[];
  map: Partial<Record<StatField, string>>; sideCol: string; teams: Teams; rows: ParsedRow[];
  date: string; opponent: string; location: string; gameId: string | "new";
  status: "ready" | "saving" | "done" | "error" | "skip"; note: string;
};

const rowsOf = (i: Pick<Item, "rawRows" | "map" | "sideCol" | "teams">) => toStatRows(i.rawRows, i.map, {
  ourNames: OUR_NAMES, sideColumn: i.teams === "both" ? i.sideCol || undefined : undefined,
  forceSide: i.teams === "both" ? undefined : i.teams,
});
// Columns a box score needs to be useful; the coach is asked to check the match when any is missing.
const KEY_FIELDS: StatField[] = ["name", "pts", "fgm", "fg3m", "ftm"];

/** Albert's file names: "La Feria 2026-11-21 - Hudl Mercedes athletes.csv" -> opponent and date. */
function fromFileName(name: string) {
  const m = /^(.+?)\s+(\d{4}-\d{2}-\d{2})\s+-\s+/.exec(name);
  return m ? { opponent: m[1].trim(), date: m[2] } : null;
}

/**
 * Pick the game a file belongs to: same date and same opponent. A different name on the same
 * date is NOT matched automatically (it could be the other game of a tournament day, and its
 * box score would be replaced); the row offers it in the Game list instead.
 */
function matchGame(all: ExistingGame[], date: string, opponent: string, scouting = false, tally?: TallyHistoryGame) {
  // Scouting film is two other teams, so it never takes one of our games' files or the other way round.
  const games = all.filter((g) => (g.kind === "scouting") === scouting);
  if (!date) {
    // Hudl files have no date: use the opponent when only one game was against them.
    const vs = games.filter((g) => sameTeam(g.opponent, opponent));
    return vs.length === 1 ? vs[0] : undefined;
  }
  const onDay = games.filter((g) => g.game_date === date);
  if (tally) {
    // A Tally game replaces the shots and plays of the one it lands on, so a name that is only close isn't enough.
    const same = onDay.filter((g) => exactTeam(g.opponent, opponent) && (!scouting || !g.other_team || exactTeam(g.other_team, tally.ourTeam)));
    return same.length === 1 ? same[0] : undefined;
  }
  // The exact name first. When two games fit equally well, the coach picks one in the list.
  const exact = onDay.filter((g) => exactTeam(g.opponent, opponent));
  const fits = exact.length ? exact : onDay.filter((g) => sameTeam(g.opponent, opponent));
  if (fits.length) return fits.length === 1 ? fits[0] : undefined;
  return (!opponent.trim() && onDay.length === 1 ? onDay[0] : undefined);
}

/**
 * Import Tiger Tally files (and other box score CSVs) for many games at once. Each file
 * is matched to a game by its date and opponent; games that don't exist yet are created.
 */
/**
 * Which team a one-team file is for. Albert names opponent files "... opp ...";
 * otherwise players we know (roster and earlier box scores) mean it's ours.
 */
function guessTeams(fileName: string, names: string[], ourNames: string[], opponent = ""): { teams: "us" | "opp"; sure: boolean } {
  if (/\b(opp|opponents?)\b/i.test(fileName)) return { teams: "opp", sure: true };
  // "La Feria 2026-11-21 - Hudl Mercedes athletes.csv": the part after the date names the team.
  const tail = fileName.replace(/\.[a-z]+$/i, "").split(/\s+-\s+/).slice(1).join(" ").toLowerCase();
  if (tail) {
    if (OUR_NAMES.some((o) => tail.includes(o))) return { teams: "us", sure: true };
    if (opponent && sameTeam(tail.replace(/\b(hudl|athletes|team|shot|shots|chart|by|athlete|lineups|overall|totals|averages|type)\b/g, ""), opponent)) return { teams: "opp", sure: true };
  }
  const known = new Set(ourNames.map((n) => n.toLowerCase().trim()).filter(Boolean));
  const hits = names.filter((n) => {
    const l = n.toLowerCase().trim();
    return known.has(l) || l.split(/\s+/).some((part) => part.length > 2 && known.has(part));
  }).length;
  if (hits >= 2) return { teams: "us", sure: true };
  return { teams: hits === 0 && names.length >= 3 ? "opp" : "us", sure: false };
}

export default function BulkImport({ teamId, games, ourPlayerNames = [] }: { teamId: string; games: ExistingGame[]; ourPlayerNames?: string[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);

  async function add(files: FileList) {
    const next: Item[] = [];
    for (const file of Array.from(files)) {
      const base = { key: `${file.name}-${file.size}-${file.lastModified}`, file, kind: "box" as const, shots: null, locs: null, makes: null, rawRows: [], headers: [], map: {}, sideCol: "", teams: "both" as Teams, rows: [], report: null,
        date: "", opponent: "", location: "home", gameId: "new" as const };
      try {
        if (/\.json$/i.test(file.name) || file.type === "application/json") {
          const json = JSON.parse(await file.text());
          if (isHudlZonesJson(json)) {
            json.games.forEach((g, i) => {
              const doc = docFromHudlZones(g);
              const charts = doc.charts.filter((c) => c.cells.length);
              const hit = matchGame(games, g.date, g.opponent);
              const fg = charts.flatMap((c) => c.cells).reduce((t, c) => ({ m: t.m + c.m, a: t.a + c.a }), { m: 0, a: 0 });
              next.push({ ...base, key: `hudl-zones:${file.name}:${i}`, kind: "shots", shots: doc, teams: g.side, date: hit?.game_date ?? g.date,
                opponent: hit?.opponent ?? g.opponent, location: g.location ?? doc.title?.location ?? "home", gameId: hit?.id ?? "new", status: "ready",
                note: `Hudl shot chart · ${g.side === "us" ? "Tigers" : "opponent"} · ${charts.length} athletes · FG ${fg.m}-${fg.a}` });
            });
            continue;
          }
          if (isHudlMoments(json)) {
            const d = parseHudlMoments(json);
            const hit = matchGame(games, d.date, d.opponent);
            next.push({ ...base, kind: "makes", makes: d, date: hit?.game_date ?? d.date, opponent: hit?.opponent ?? d.opponent,
              gameId: hit?.id ?? "new", status: hit ? "ready" : "error",
              note: hit ? `Hudl made baskets · ${d.makes.length} · ${finalScore(d)} · replaces baskets you haven't confirmed` : "Add this game and link its film first" });
            continue;
          }
          if (!isTallyHistory(json)) throw new Error("not a Tiger Tally history export");
          const hist = parseTallyHistory(json, OUR_NAMES);
          if (!hist.length) throw new Error("no games in this Tiger Tally history");
          for (const g of hist) {
            const key = `tally-history:${g.id}`;
            const label = `Tiger Tally shot spots · ${g.ourTeam} vs ${g.opponent}`;
            if (g.scouting) {
              // The Tally's own team is the one being scouted, which is the "opponent" here, unless the
              // game in the app is set up the other way round.
              const asIs = matchGame(games, g.date, g.opponent, true, g);
              const s = asIs ? g : flipTallyGame(g);
              const hit = asIs ?? matchGame(games, s.date, s.opponent, true, s);
              next.push({ ...base, key, kind: "locs", locs: s, date: s.date, opponent: hit?.opponent ?? s.opponent, teams: "both", gameId: hit?.id ?? "new",
                location: s.venue === "away" ? "away" : s.venue === "neutral" ? "neutral" : "home", status: hit ? "ready" : "skip",
                note: `Scouting: ${s.opponent} vs ${s.ourTeam} · ${s.shots.length} spots${hit ? "" : " · skipped, press undo to add it as a scouting game"}` });
              continue;
            }
            const hit = matchGame(games, g.date, g.opponent, false, g);
            const t = g.totals;
            const unloc = g.unlocated.us + g.unlocated.opp;
            next.push({ ...base, key, kind: "locs", locs: g, teams: "both", date: g.date, opponent: hit?.opponent ?? g.opponent,
              location: g.venue === "away" ? "away" : g.venue === "neutral" ? "neutral" : "home", gameId: hit?.id ?? "new", status: "ready",
              note: `${label} · ${g.shots.length} spots · FG ${t.us.fgm}-${t.us.fga} / ${t.opp.fgm}-${t.opp.fga}${unloc ? ` · ${unloc} shots with no spot` : ""}` });
          }
          continue;
        }
        if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
          const doc = await readHudlShotPdf(file);
          const charts = doc.charts.filter((c) => c.cells.length);
          if (!charts.length) throw new Error("no Hudl shot chart numbers found in this PDF");
          if (charts.every((c) => !c.jersey) && charts.some((c) => /^(layup|jump shot|dunk|floater|catch and shoot|drive|contested|post move|hook shot|no tagged types)/i.test(c.label))) {
            throw new NotYet("shots-by-type chart: not imported yet");
          }
          const guess = guessTeams(file.name, charts.map((c) => c.name ?? ""), ourPlayerNames, fromFileName(file.name)?.opponent ?? doc.title?.opponent);
          const named = fromFileName(file.name);
          const opponent = named?.opponent ?? doc.title?.opponent ?? "";
          const date = named?.date ?? doc.date ?? dateFromFileName(file.name) ?? "";
          const hit = matchGame(games, date, opponent);
          next.push({ ...base, kind: "shots", shots: doc, teams: guess.teams, date: hit?.game_date ?? date,
            opponent: hit?.opponent ?? opponent, location: doc.title?.location ?? "home", gameId: hit?.id ?? "new",
            status: "ready", note: `Hudl shot chart · ${doc.layout === "team" ? "whole team" : `${charts.length} athletes`}${guess.sure ? "" : " · check the team"}` });
          continue;
        }
        const { headers, rows, report, hudl } = parseCsv(await file.text());
        if (hudl?.kind === "lineups") throw new NotYet("Hudl lineups report: not imported yet");
        if (!headers.length) throw new Error("no header row");
        const map = guessColumnMap(headers);
        const sideCol = headers.find((h) => /^(team|side|squad)$/i.test(h)) ?? "";
        // A file with no team column and no team section rows is one team: ours unless the coach says otherwise.
        const guess = hudl?.side ? { teams: hudl.side, sure: true }
          : hudl ? guessTeams(file.name, rows.map((r) => r.Athletes ?? ""), ourPlayerNames, fromFileName(file.name)?.opponent ?? hudl.title.opponent) : null;
        const teams: Teams = report || sideCol ? "both" : guess?.teams ?? "us";
        const parsed = rowsOf({ rawRows: rows, map, sideCol, teams });
        if (!parsed.length) throw new Error("no player lines found");
        const missing = KEY_FIELDS.filter((f) => !map[f]);
        const fallbackOpp = sideCol ? rows.map((r) => r[sideCol]).find((v) => v && !OUR_NAMES.some((o) => v.toLowerCase().includes(o))) ?? "" : "";
        const meta = hudl
          ? { opponent: hudl.title.opponent, location: hudl.title.location, date: hudl.date ?? null }
          : gameFromMeta(report?.meta ?? {}, fallbackOpp, OUR_NAMES);
        const named = fromFileName(file.name);
        // Hudl titles use short names ("MHS @ MCA"); a name in the file name wins.
        if (named && hudl) meta.opponent = named.opponent;
        const date = meta.date ?? named?.date ?? dateFromFileName(file.name) ?? "";
        const hit = matchGame(games, date, meta.opponent);
        const kindNote = report ? "Tiger Tally"
          : hudl ? `Hudl stats${guess && !guess.sure ? " · check the team" : ""}${hudl.title.statType === "Averages" && hudl.gp > 1 ? " · averages over several games: export one game, Totals" : ""}`
          : `Box score CSV${missing.length ? ` · check columns (no ${missing.map((f) => FIELD_LABELS[f]).join(", ")})` : ""}`;
        // The Tally is the stat sheet of record: a Hudl box score doesn't replace one unless the coach says so.
        const keep = !!hudl && !!hit?.has_tally;
        next.push({ ...base, report, rawRows: rows, headers, map, sideCol, teams, rows: parsed, date: hit?.game_date ?? date,
          opponent: hit?.opponent ?? meta.opponent, location: meta.location, gameId: hit?.id ?? "new",
          status: keep ? "skip" : "ready", note: keep ? `${kindNote} · game already has a box score, skipped (undo to replace it)` : kindNote });
      } catch (e) {
        next.push(e instanceof NotYet ? { ...base, status: "skip", note: e.message }
          : { ...base, status: "error", note: `Couldn't read: ${(e as Error).message}` });
      }
    }
    setItems((cur) => {
      const all = [...cur.filter((c) => !next.some((n) => n.key === c.key)), ...next];
      // Hudl files often carry no date; borrow it from another file for the same opponent.
      // Only when every dated file for that opponent has the same date: teams met twice can't be guessed.
      for (const it of all) {
        if (it.date || it.status === "error") continue;
        const twins = all.filter((o) => o.date && o.opponent && sameTeam(o.opponent, it.opponent));
        if (twins.length && new Set(twins.map((t) => t.date)).size === 1) { it.date = twins[0].date; it.gameId = twins[0].gameId; }
      }
      // A one-line team total (Hudl game log or overall report) would wipe out the per-player
      // lines from an athletes file for the same game and team, so it is skipped.
      const teamOnly = (i: Item) => i.kind === "box" && i.rows.length === 1 && i.rows[0].name === "Team";
      for (const it of all) {
        if (!teamOnly(it) || it.status !== "ready") continue;
        const fuller = all.find((o) => o !== it && o.kind === "box" && !teamOnly(o) && o.status !== "error"
          && o.date === it.date && sameTeam(o.opponent, it.opponent) && (o.teams === it.teams || o.teams === "both"));
        if (fuller) { it.status = "skip"; it.note += ` · skipped: ${fuller.file.name} has the player lines`; }
      }
      // A whole-team shot chart adds nothing when the same team's by-athlete chart is here.
      for (const it of all) {
        if (it.kind !== "shots" || it.shots?.layout !== "team" || it.status !== "ready") continue;
        const ath = all.find((o) => o.kind === "shots" && o.shots?.layout === "athlete" && o.status === "ready"
          && o.date === it.date && sameTeam(o.opponent, it.opponent) && o.teams === it.teams);
        if (ath) { it.status = "skip"; it.note += ` · skipped: ${ath.file.name} has the same shots by player`; }
      }
      // Two Tally games for the same game would each replace the other, so the coach says which one counts.
      const target = (i: Item) => (i.gameId !== "new" ? i.gameId : `${i.date} ${i.opponent.toLowerCase()} ${!!i.locs?.scouting}`);
      const ready = all.filter((i) => i.kind === "locs" && i.status === "ready");
      for (const it of ready) {
        if (ready.filter((o) => target(o) === target(it)).length < 2) continue;
        it.status = "skip"; it.note += " · skipped: more than one Tally game fits this one, press undo on the right one";
      }
      return all.sort((a, b) => a.date.localeCompare(b.date) || a.opponent.localeCompare(b.opponent));
    });
  }

  const update = (key: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => {
    // A date typed on one Hudl file also fills the undated files for the same opponent.
    const src = cur.find((c) => c.key === key);
    if (i.key !== key && patch.date && src && !i.date && i.status === "ready" && sameTeam(i.opponent, src.opponent)) {
      return { ...i, date: patch.date, gameId: matchGame(games, patch.date, i.opponent)?.id ?? "new" };
    }
    if (i.key !== key) return i;
    const n = { ...i, ...patch };
    if (patch.map !== undefined || patch.teams !== undefined) n.rows = rowsOf(n);
    if (patch.date !== undefined || patch.opponent !== undefined) {
      n.gameId = matchGame(games, n.date, n.opponent, !!n.locs?.scouting, n.locs ?? undefined)?.id ?? "new";
      if (n.status === "error" && (n.rows.length || n.shots)) n.status = "ready";
    }
    return n;
  }));

  async function importAll() {
    setBusy(true);
    const supabase = createClient();
    // Box scores first, so shot charts find the lines they go on.
    const order = [...items].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "box" ? -1 : b.kind === "box" ? 1 : 0));
    for (const it of order) {
      if (it.status !== "ready") continue;
      if ((!it.date && it.gameId === "new") || !it.opponent) { update(it.key, { status: "error", note: "Needs a date and an opponent." }); continue; }
      update(it.key, { status: "saving" });
      try {
        let game = games.find((g) => g.id === it.gameId)
          ?? matchGame(games, it.date, it.opponent, !!it.locs?.scouting, it.locs ?? undefined);
        if (!game && games.filter((g) => g.game_date === it.date && (it.locs ? exactTeam : sameTeam)(g.opponent, it.opponent) && (g.kind === "scouting") === !!it.locs?.scouting).length > 1) {
          throw new Error("More than one game that day fits. Pick the right one in the Game list, then press skip and undo.");
        }
        if (it.kind === "makes") {
          if (!game) throw new Error("Add this game and link its film first, then pick the file again.");
          const n = await saveHudlMoments(supabase, game.id, game.team_id, it.makes!);
          update(it.key, { status: "done", gameId: game.id, note: n ? `${n} baskets added; your Mac is cutting the clips` : "Every basket was here already" });
          continue;
        }
        if (it.kind === "shots") {
          const side = it.teams === "opp" ? "opp" : "us";
          if (!game) {
            // A game only Hudl has: create it so its shot chart has a home.
            const { data, error } = await supabase.from("games").insert({
              team_id: teamId, season: seasonFor(it.date), game_date: it.date, opponent: it.opponent, location: it.location, kind: "game",
            }).select("id, team_id, season, game_date, opponent, our_score, kind").single();
            if (error) throw error;
            game = { ...data, has_tally: false };
            games.push(game);
          }
          // Every attempt by Hudl zone, for each player (the game's shot chart page and season charts).
          const n = await saveHudlShots(supabase, game.id, side, it.shots!);
          // Zones on the box score lines too, when the game has a box score for that side.
          const { count } = await supabase.from("player_game_stats").select("id", { count: "exact", head: true }).eq("game_id", game.id).eq("side", side);
          let onLines = "";
          if (count) {
            const { matched, kept } = await saveHudlZones(supabase, game.id, side, it.shots!);
            onLines = matched ? ` · zones on ${matched} box score line${matched === 1 ? "" : "s"}` : kept ? " · Tiger Tally box score zones kept" : "";
          }
          update(it.key, { status: "done", gameId: game.id, note: `${n} Hudl shots saved${onLines}` });
          continue;
        }
        if (!game && it.kind === "locs") {
          // A game only the Tally app tracked: create it so its shots have a home.
          const { data, error } = await supabase.from("games").insert({
            team_id: teamId, season: seasonFor(it.date), game_date: it.date, opponent: it.opponent, location: it.location,
            ...(it.locs!.scouting ? { kind: "scouting", other_team: it.locs!.ourTeam } : { kind: "game" }),
          }).select("id, team_id, season, game_date, opponent, our_score, kind").single();
          if (error) throw error;
          game = { ...data, has_tally: false };
          games.push(game);
        }
        if (it.kind === "locs") {
          const { shots, plays } = await saveTallyGame(supabase, game!.id, it.locs!);
          update(it.key, { status: "done", gameId: game!.id, note: `${shots} shot spots and ${plays} plays saved` });
          continue;
        }
        if (!game) {
          const { data, error } = await supabase.from("games").insert({
            team_id: teamId, season: seasonFor(it.date), game_date: it.date, opponent: it.opponent,
            location: it.location, kind: "game",
          }).select("id, team_id, season, game_date, opponent, our_score, kind").single();
          if (error) throw error;
          game = { ...data, has_tally: false };
          games.push(game); // later files for the same game find it
        }
        const { lines, totals } = await saveBoxScore(supabase, game, {
          file: it.file, rows: it.rows, report: it.report, rawRows: it.rawRows, map: it.map, sideCol: it.sideCol,
          onlySide: it.teams === "both" ? undefined : it.teams, source: it.report ? "tally" : "csv",
        });
        update(it.key, { status: "done", gameId: game.id, note: `${lines} lines · ${totals.us}-${totals.opp}` });
      } catch (e) {
        update(it.key, { status: "error", note: (e as { message?: string }).message ?? String(e) });
      }
    }
    setBusy(false);
    router.refresh();
  }

  const ready = items.filter((i) => i.status === "ready").length;
  // Existing games a row could belong to: the same date (another name for the opponent, e.g.
  // Tally's "Cc Miller" is Hudl's "Roy Miller"), or with no date, the same opponent.
  const candidates = (it: Item) => games.filter((x) => x.id === it.gameId
    || (x.kind === "scouting") === !!it.locs?.scouting && (it.date ? x.game_date === it.date : !!it.opponent && sameTeam(x.opponent, it.opponent)));

  return (
    <section className="card space-y-4">
      <input type="file" multiple accept=".csv,.pdf,.json,text/csv,application/pdf,application/json"
        className="block text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white"
        onChange={(e) => e.target.files?.length && add(e.target.files)} />
      {items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-white/60">
              <tr><th className="py-1">File</th><th>Date</th><th>Opponent</th><th>Stats for</th><th>Game</th><th className="pr-2 text-right">Score (file)</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const t = sideTotals(it.rows);
                const g = games.find((x) => x.id === it.gameId);
                const editable = it.status === "ready" || it.status === "error";
                return (
                  <Fragment key={it.key}>
                  <tr className="border-t border-line align-middle">
                    <td className="max-w-48 truncate py-1.5 pr-2" title={it.file.name}>{it.file.name}<div className="text-xs text-white/50">{it.note}</div></td>
                    <td className="pr-2"><input type="date" className="input w-36 py-1" value={it.date} disabled={!editable}
                      onChange={(e) => update(it.key, { date: e.target.value })} /></td>
                    <td className="pr-2"><input className="input w-40 py-1" value={it.opponent} disabled={!editable}
                      onChange={(e) => update(it.key, { opponent: e.target.value })} /></td>
                    <td className="pr-2">
                      <select className="input w-40 py-1" value={it.teams} disabled={!editable || it.kind === "locs" || it.kind === "makes"}
                        onChange={(e) => update(it.key, { teams: e.target.value as Teams })}>
                        {it.kind !== "shots" && <option value="both">Both teams</option>}
                        <option value="us">Tigers only</option>
                        <option value="opp">Opponent only</option>
                      </select>
                    </td>
                    <td className="pr-2 text-xs">
                      {editable && candidates(it).length > 0 && (
                        <select className="input mb-1 w-44 py-1" value={it.gameId} aria-label="Game"
                          onChange={(e) => setItems((cur) => cur.map((c) => {
                            if (c.key !== it.key) return c;
                            const pick = games.find((x) => x.id === e.target.value);
                            return pick ? { ...c, gameId: pick.id, opponent: pick.opponent, date: pick.game_date } : { ...c, gameId: "new" };
                          }))}>
                          <option value="new">New game</option>
                          {candidates(it).map((x) => <option key={x.id} value={x.id}>{x.game_date} vs {x.opponent}</option>)}
                        </select>
                      )}
                      {it.gameId === "new" && editable && candidates(it).length > 0 && (
                        <div className="mb-1 text-amber-200">Another game {it.date ? "that day" : "with this name"}: pick it if it&apos;s the same game</div>
                      )}
                      {editable && it.gameId === "new" && (() => {
                        // Files in this batch for the same day under another name would make two games.
                        const other = items.find((o) => o !== it && o.date === it.date && o.status !== "skip" && o.status !== "error"
                          && o.opponent && !sameTeam(o.opponent, it.opponent) && !games.some((x) => x.id === o.gameId));
                        return other && it.date ? <div className="mb-1 text-amber-200">{other.file.name.length > 0 && `Also on ${it.date}: "${other.opponent}". Same game? Use one name for both.`}</div> : null;
                      })()}
                      {g ? <Link href={`/games/${g.id}`} className="hover:text-accent">Existing game{it.kind !== "box" ? "" : g.has_tally ? (it.teams === "both" ? " (box score will be replaced)" : ` (${it.teams === "us" ? "Tigers" : "opponent"} lines will be replaced)`) : ""}</Link>
                        : <span className="text-accent">New game</span>}
                    </td>
                    <td className="pr-2 text-right font-mono">{it.kind === "makes" ? finalScore(it.makes!) : it.kind === "locs" ? <span className="font-sans text-xs text-white/60">shot spots</span> : it.kind === "shots" ? <span className="font-sans text-xs text-white/60">shot chart</span> : it.rows.length ? `${t.us}-${t.opp}` : ""}</td>
                    <td className="pr-2 text-xs">
                      {it.status === "done" ? <span className="text-emerald-300">✓ Imported</span>
                        : it.status === "saving" ? "Saving…" : it.status === "error" ? <span className="text-amber-300">Needs a look</span>
                        : it.status === "skip" ? <span className="text-white/50">Skipped</span> : "Ready"}
                    </td>
                    <td className="text-right">
                      {editable && <button className="text-xs text-white/50 hover:text-white"
                        onClick={() => update(it.key, { status: it.status === "skip" ? "ready" : "skip" })}>skip</button>}
                      {it.status === "skip" && <button className="text-xs text-white/50 hover:text-white" onClick={() => update(it.key, { status: "ready" })}>undo</button>}
                    </td>
                  </tr>
                  {!it.report && it.headers.length > 0 && editable && (
                    <tr><td colSpan={8} className="pb-2">
                      <details>
                        <summary className="cursor-pointer text-xs text-white/60">Columns ({Object.keys(it.map).length} matched) · {it.rows.length} lines</summary>
                        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {STAT_FIELDS.map((f) => (
                            <label key={f} className="text-xs">
                              <span className="text-white/60">{FIELD_LABELS[f]}</span>
                              <select className="input mt-0.5 py-1" value={it.map[f] ?? ""}
                                onChange={(e) => update(it.key, { map: { ...it.map, [f]: e.target.value || undefined } })}>
                                <option value="">—</option>
                                {it.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      </details>
                    </td></tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && (
        <div className="flex items-center gap-3">
          <button className="btn" disabled={busy || !ready} onClick={importAll}>Import {ready} file{ready === 1 ? "" : "s"}</button>
          <button className="btn-ghost" disabled={busy} onClick={() => setItems([])}>Clear</button>
          <Link href="/shots" className="ml-auto muted hover:text-white">Season shot charts →</Link>
        </div>
      )}
    </section>
  );
}
