"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  FIELD_LABELS, STAT_FIELDS, guessColumnMap, parseCoachCuts, parseCsv, sideTotals, toStatRows,
  type CoachCut, type StatField, type TallyReport,
} from "@/lib/tally";
import type { Game } from "@/lib/types";
import { saveBoxScore } from "@/lib/importTally";
import { saveTallyPlays, saveTallyShots } from "@/lib/importShots";
import { historyGameFor, isTallyHistory, parseTallyHistory, type TallyHistoryGame } from "@/lib/tallyHistory";
import { fmtDate } from "@/lib/season";

type Csv = { kind: "csv"; file: File; headers: string[]; rows: Record<string, string>[]; report: TallyReport | null };
type Cuts = { kind: "cuts"; file: File; name: string; cuts: CoachCut[] };
/** The Tiger Tally app's history: shot spots and every play, for one or many games. */
type History = { kind: "history"; file: File; game: TallyHistoryGame };

const OUR_NAMES = ["mercedes", "tigers"];

export default function TallyImport({ game, imports, isCoach }: {
  game: Game; imports: { id: string; file_name: string; kind: string; row_count: number | null; imported_at: string }[]; isCoach: boolean;
}) {
  const router = useRouter();
  const usName = game.kind === "scouting" ? game.other_team || "Other team" : "Tigers";
  const [loaded, setLoaded] = useState<Csv | Cuts | History | null>(null);
  const [map, setMap] = useState<Partial<Record<StatField, string>>>({});
  const [sideCol, setSideCol] = useState("");
  // Files without a team column (Hudl exports one team per file) say which team they are for.
  const [oneTeam, setOneTeam] = useState<"" | "us" | "opp">("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onFile(file: File) {
    setMsg(null);
    const text = await file.text();
    try {
      if (file.name.toLowerCase().endsWith(".json") || text.trimStart().startsWith("{") || text.trimStart().startsWith("[")) {
        const json = JSON.parse(text);
        if (isTallyHistory(json)) {
          const all = parseTallyHistory(json, OUR_NAMES), hit = historyGameFor(all, game);
          if (!hit) throw new Error(`none of its ${all.length} game${all.length === 1 ? "" : "s"} is ${usName} vs ${game.opponent} on ${fmtDate(game.game_date)}.`);
          setLoaded({ kind: "history", file, game: hit });
          return;
        }
        const { name, cuts } = parseCoachCuts(text);
        setLoaded({ kind: "cuts", file, name, cuts });
      } else {
        const { headers, rows, report } = parseCsv(text);
        if (!headers.length) throw new Error("No header row found.");
        setLoaded({ kind: "csv", file, headers, rows, report });
        setMap(guessColumnMap(headers));
        const side = headers.find((h) => /^(team|side|squad)$/i.test(h)) ?? "";
        setSideCol(side);
        setOneTeam(report || side ? "" : /\bopp/i.test(file.name) ? "opp" : "us");
      }
    } catch (e) {
      setLoaded(null);
      setMsg(`Couldn't read ${file.name}: ${(e as Error).message}`);
    }
  }

  const preview = useMemo(
    () => (loaded?.kind === "csv" ? toStatRows(loaded.rows, map, { ourNames: OUR_NAMES, sideColumn: sideCol || undefined, forceSide: oneTeam || undefined, oppName: game.kind === "scouting" ? game.opponent : undefined }) : []),
    [loaded, map, sideCol, oneTeam, game.kind, game.opponent],
  );
  const totals = sideTotals(preview);

  async function saveOriginal(supabase: ReturnType<typeof createClient>, file: File) {
    const path = `${game.team_id}/${game.id}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
    const { error } = await supabase.storage.from("tally").upload(path, file, { upsert: false });
    return error ? null : path;
  }

  async function saveCsv(c: Csv) {
    const { lines } = await saveBoxScore(createClient(), game, {
      file: c.file, rows: preview, report: c.report, rawRows: c.rows, map, sideCol, onlySide: oneTeam || undefined,
    });
    return `Imported ${lines} lines (${usName} ${totals.us}${totals.opp ? `, ${game.opponent} ${totals.opp}` : ""}).`;
  }

  async function saveCuts(c: Cuts) {
    const supabase = createClient();
    const storage_path = await saveOriginal(supabase, c.file);
    const { error } = await supabase.from("tally_imports").insert({
      game_id: game.id, file_name: c.file.name, storage_path, kind: "coach_cuts_json", row_count: c.cuts.length, raw: c.cuts,
    });
    if (error) throw error;
    const { data: evs, error: evErr } = await supabase.from("events").insert(c.cuts.map((cut) => ({
      game_id: game.id, type: "coach_cut", title: cut.title, note: cut.note,
      t_start_s: Math.max(0, cut.t - 5), t_event_s: cut.t, t_end_s: cut.t + 7,
      points: cut.pts ?? null, source: "coach", clip_status: game.film_source === "mac" ? "pending" : "no_film",
    }))).select("id");
    if (evErr) throw evErr;
    // Keep the old app's grouping: one playlist per cuts file.
    const { data: pl } = await supabase.from("playlists").insert({
      team_id: game.team_id, name: `${c.name}`, description: `Imported from ${c.file.name}`,
    }).select("id").single();
    if (pl && evs) {
      await supabase.from("playlist_items").insert(evs.map((e, i) => ({ playlist_id: pl.id, event_id: e.id, position: i })));
    }
    if (game.film_source === "mac") {
      await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    }
    return `Added ${c.cuts.length} coach cuts and a playlist "${c.name}".`;
  }

  async function saveHistory(h: History) {
    const supabase = createClient();
    const shots = await saveTallyShots(supabase, game.id, h.game.shots);
    const plays = await saveTallyPlays(supabase, game.id, h.game.plays);
    return `Imported ${shots} shot spots and ${plays} plays.`;
  }

  async function save() {
    if (!loaded) return;
    setBusy(true); setMsg(null);
    try {
      setMsg(loaded.kind === "csv" ? await saveCsv(loaded) : loaded.kind === "history" ? await saveHistory(loaded) : await saveCuts(loaded));
      setLoaded(null);
      router.refresh();
    } catch (e) {
      setMsg(`Import failed: ${(e as { message?: string }).message ?? e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Tiger Tally</h2>
      <p className="muted">The Tally is the source of truth for stats. Import its CSV box score, its game history file (shot spots and every play), or a coach cuts JSON from the old film room.</p>
      {imports.length > 0 && (
        <ul className="text-sm text-white/70">
          {imports.slice(0, 3).map((i) => (
            <li key={i.id}>✓ {i.file_name} · {i.row_count} rows · {new Date(i.imported_at).toLocaleString()}</li>
          ))}
        </ul>
      )}
      {isCoach && (
        <input type="file" accept=".csv,.json,text/csv,application/json"
          className="block text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      )}

      {loaded?.kind === "csv" && (
        <div className="space-y-3">
          <details open={Object.keys(map).length < 4}>
            <summary className="cursor-pointer text-sm">Columns ({Object.keys(map).length} matched)</summary>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {STAT_FIELDS.map((f) => (
                <label key={f} className="text-xs">
                  <span className="text-white/60">{FIELD_LABELS[f]}</span>
                  <select className="input mt-0.5 py-1" value={map[f] ?? ""}
                    onChange={(e) => setMap({ ...map, [f]: e.target.value || undefined })}>
                    <option value="">—</option>
                    {loaded.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
              <label className="text-xs">
                <span className="text-white/60">Team column</span>
                <select className="input mt-0.5 py-1" value={sideCol} onChange={(e) => setSideCol(e.target.value)}>
                  <option value="">— (section rows)</option>
                  {loaded.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            </div>
          </details>
          {oneTeam && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-white/60">Stats for</span>
              <select className="input w-auto py-1" value={oneTeam} onChange={(e) => setOneTeam(e.target.value as "us" | "opp")}>
                <option value="us">{usName}</option>
                <option value="opp">{game.opponent}</option>
              </select>
              <span className="text-xs text-white/50">Only that team&apos;s lines are replaced.</span>
            </label>
          )}
          <div className="max-h-56 overflow-auto rounded border border-line">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel text-left text-white/60">
                <tr><th className="p-1">Side</th><th>#</th><th>Player</th><th className="text-right">PTS</th><th className="text-right">FG</th><th className="text-right">REB</th></tr>
              </thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i} className={`border-t border-line ${r.is_team_total ? "text-white/50" : ""}`}>
                    <td className="p-1">{r.side === "us" ? usName : game.opponent}</td>
                    <td className="font-mono">{r.jersey_number}</td><td>{r.name}</td>
                    <td className="text-right font-mono">{r.pts}</td>
                    <td className="text-right font-mono">{r.fga != null ? `${r.fgm ?? 0}-${r.fga}` : ""}</td>
                    <td className="pr-1 text-right font-mono">{r.reb}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm">
            {usName} {totals.us}{totals.opp ? ` · ${game.opponent} ${totals.opp}` : ""}
            {game.our_score != null && totals.us !== game.our_score && (
              <span className="ml-2 text-amber-300">Final score says {game.our_score}-{game.opp_score}.</span>
            )}
          </p>
          <button className="btn" disabled={busy || !preview.length} onClick={save}>Import {preview.length} lines</button>
        </div>
      )}

      {loaded?.kind === "history" && (
        <div className="space-y-2">
          <p className="text-sm">
            {loaded.game.ourTeam} vs {loaded.game.opponent}, {fmtDate(loaded.game.date)}: {loaded.game.shots.length} shot spots and {loaded.game.plays.length} plays.
          </p>
          <p className="text-xs text-white/60">Replaces shot spots and plays you imported for this game before.</p>
          <button className="btn" disabled={busy} onClick={save}>Import this game</button>
        </div>
      )}

      {loaded?.kind === "cuts" && (
        <div className="space-y-2">
          <p className="text-sm">{loaded.name}: {loaded.cuts.length} coach cuts.</p>
          <ul className="max-h-40 overflow-auto text-xs text-white/70">
            {loaded.cuts.map((c, i) => <li key={i}>{Math.floor(c.t / 60)}:{String(c.t % 60).padStart(2, "0")} · {c.title}</li>)}
          </ul>
          <button className="btn" disabled={busy} onClick={save}>Import cuts</button>
        </div>
      )}
      {msg && <p className="text-sm text-amber-200">{msg}</p>}
    </section>
  );
}
