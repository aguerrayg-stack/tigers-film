import type { SupabaseClient } from "@supabase/supabase-js";
import { STAT_FIELDS, sideTotals, type ParsedRow, type StatField, type TallyReport } from "./tally";
import type { Game } from "./types";
import { hudlZoneTotals, type HudlCell, type HudlShotDoc } from "./hudlShots";

/**
 * Save a box score for one game: keep the original file, record the import, replace the
 * game's box score lines and link our lines to the roster by jersey number.
 * Used by the single-game Tally panel and the several-games Import page.
 */
export async function saveBoxScore(supabase: SupabaseClient, game: Pick<Game, "id" | "team_id" | "season" | "our_score" | "opponent"> & { kind?: string }, opts: {
  file: File; rows: ParsedRow[]; report: TallyReport | null; rawRows?: Record<string, string>[];
  map: Partial<Record<StatField, string>>; sideCol?: string; source?: string;
  /** The file has only one team's stats: replace just that side's lines. */
  onlySide?: "us" | "opp";
}) {
  const { file, rows: preview, report, map } = opts;
  const path = `${game.team_id}/${game.id}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
  const up = await supabase.storage.from("tally").upload(path, file, { upsert: false });
  const storage_path = up.error ? null : path;
  const { data: imp, error } = await supabase.from("tally_imports").insert({
    game_id: game.id, file_name: file.name, storage_path, kind: "box_csv",
    row_count: preview.length, column_map: { ...map, side: opts.sideCol || null, only_side: opts.onlySide ?? null, source: opts.source ?? "tally" },
    raw: report ?? { rows: opts.rawRows ?? [] },
  }).select("id").single();
  if (error) throw error;

  const { data: roster } = await supabase.from("players").select("id, jersey_number")
    .eq("team_id", game.team_id).eq("season", game.season).eq("is_opponent", false);
  // In scouting games "us" is another team, so its numbers are not our players.
  const byJersey = new Map((game.kind === "scouting" ? [] : roster ?? []).map((p) => [p.jersey_number, p.id]));

  // The newest file replaces any earlier box score for this game (or for its one side).
  let delQ = supabase.from("player_game_stats").delete().eq("game_id", game.id);
  if (opts.onlySide) delQ = delQ.eq("side", opts.onlySide);
  const del = await delQ;
  if (del.error) throw del.error;
  const rows = preview.map((r) => ({
    game_id: game.id, import_id: imp.id, side: r.side, is_team_total: r.is_team_total, extra: r.extra,
    player_id: r.side === "us" && r.jersey_number ? byJersey.get(String(r.jersey_number)) ?? null : null,
    ...Object.fromEntries(STAT_FIELDS.map((f) => [f, r[f] ?? null])),
  }));
  const ins = await supabase.from("player_game_stats").insert(rows);
  if (ins.error) throw ins.error;

  const totals = sideTotals(preview);
  if (game.our_score == null && totals.us && opts.onlySide !== "opp") {
    await supabase.from("games").update({ our_score: totals.us, opp_score: totals.opp || null }).eq("id", game.id);
  }
  return { lines: rows.length, totals };
}

/** "Tigers vs McAllen High" / "Mercedes @ Edinburg" -> opponent and home/away. */
export function gameFromMeta(meta: Record<string, string>, fallbackOpponent: string, ourNames: string[]) {
  const title = meta["Game"] ?? "";
  const m = /^(.*?)\s+(vs\.?|v\.?|@|at)\s+(.*)$/i.exec(title);
  const ours = (t: string) => ourNames.some((o) => t.toLowerCase().includes(o));
  // Usually "Tigers vs X"; "X vs Tigers" or "X @ Tigers" also happen.
  const flipped = !!m && ours(m[3]) && !ours(m[1]);
  let opponent = m ? (flipped ? m[1] : m[3]).trim() : "";
  const away = m ? /^(@|at)$/i.test(m[2]) && !flipped : false;
  if (!opponent) opponent = fallbackOpponent;
  return { opponent, location: away ? "away" : "home", date: parseTallyDate(meta["Date"] ?? "") };
}

/** "Thu, Dec 10, 2026 · 2:21 PM" or "2026-12-10" -> "2026-12-10". */
export function parseTallyDate(v: string): string | null {
  const s = v.split("·")[0].trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s.replace(/^[A-Za-z]{3},\s*/, ""));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Date from a file name like "2026-12-10 McAllen.csv" or "12-10-26 mcallen.csv". */
export function dateFromFileName(name: string): string | null {
  const iso = /(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})/.exec(name);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = /(\d{1,2})[-_.](\d{1,2})[-_.](\d{2,4})/.exec(name);
  if (us) { const y = us[3].length === 2 ? `20${us[3]}` : us[3]; return `${y}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`; }
  return null;
}

/**
 * Put Hudl shot chart zones on a game's box score lines for one side: each athlete chart goes
 * on the line with the same jersey number (or name). When that side was logged team-only, every
 * chart is added up onto the team line. Returns what could not be matched.
 */
export async function saveHudlZones(supabase: SupabaseClient, gameId: string, side: "us" | "opp", doc: HudlShotDoc) {
  const { data, error } = await supabase.from("player_game_stats")
    .select("id, jersey_number, name, is_team_total, fga, extra").eq("game_id", gameId).eq("side", side);
  if (error) throw error;
  const lines = (data ?? []) as { id: string; jersey_number: string | null; name: string | null; is_team_total: boolean; fga: number | null; extra: Record<string, unknown> | null }[];
  if (!lines.length) throw new Error("Import this game's box score (Tally or Hudl stats) first, then its shot charts.");
  const players = lines.filter((l) => !l.is_team_total && l.name !== "Team" && (l.fga ?? 0) > 0);
  const teamLine = lines.find((l) => l.name === "Team") ?? lines.find((l) => l.is_team_total);
  const charts = doc.charts.filter((c) => c.cells.length);
  const updates = new Map<string, HudlCell[]>();
  const unmatched: string[] = [];

  const lower = (s: string | null) => (s ?? "").toLowerCase().trim();
  if (players.length && doc.layout === "athlete") {
    for (const c of charts) {
      const hit = players.find((l) => c.jersey && l.jersey_number === c.jersey)
        ?? players.find((l) => c.name && (lower(l.name) === lower(c.name) || lower(c.name).split(" ").includes(lower(l.name))));
      if (hit) updates.set(hit.id, [...(updates.get(hit.id) ?? []), ...c.cells]);
      else unmatched.push(c.label);
    }
  } else if (teamLine) {
    updates.set(teamLine.id, charts.flatMap((c) => c.cells));
  } else {
    // Player lines but a whole-team chart: keep the zones on a team-total line, which box
    // scores and point totals leave out, so the team's shot chart can still use them.
    const cells = charts.flatMap((c) => c.cells);
    const z = hudlZoneTotals(cells);
    const { data: made, error: insErr } = await supabase.from("player_game_stats").insert({
      game_id: gameId, side, is_team_total: true, name: "Team total",
      fgm: z.rim.m + z.mid.m + z.three.m, fga: z.rim.a + z.mid.a + z.three.a, fg3m: z.three.m, fg3a: z.three.a, extra: {},
    }).select("id").single();
    if (insErr) throw insErr;
    lines.push({ id: made.id, jersey_number: null, name: "Team total", is_team_total: true, fga: null, extra: {} });
    updates.set(made.id, cells);
  }

  let kept = 0;
  for (const [id, cells] of updates) {
    const z = hudlZoneTotals(cells);
    const line = lines.find((l) => l.id === id)!;
    // The Tiger Tally is the box score of record: its own rim/mid numbers stay.
    const ex = line.extra ?? {};
    if (ex["RIM A"] != null && ex.zones_from !== "hudl") { kept++; continue; }
    const extra = {
      ...(line.extra ?? {}),
      "RIM M": String(z.rim.m), "RIM A": String(z.rim.a), "MID M": String(z.mid.m), "MID A": String(z.mid.a),
      hudl_zones: cells, zones_from: "hudl",
    };
    const { error: e } = await supabase.from("player_game_stats").update({ extra }).eq("id", id);
    if (e) throw e;
  }
  return { matched: updates.size - kept, kept, unmatched };
}
