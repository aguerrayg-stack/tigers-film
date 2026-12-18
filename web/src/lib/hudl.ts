import Papa from "papaparse";
import type { StatField } from "./tally";

/*
 * Hudl exports (Reports > Stats > Export > Download CSV, and Reports > Shot Chart > Print to PDF).
 *
 * Stats CSV: line 1 is the report title, e.g. "MHS vs Sharyland Pioneer — All Athletes — Totals",
 * then a header row. Grouped by Athlete the first columns are "#,Athletes"; grouped Overall they are
 * "Games" with an "Overall" row (team totals) and period rows. Columns named "0" are spacers.
 * Hudl's PF means points FOR (the player's or team's points), not personal fouls; fouls are FOUL.
 * The title doesn't say which team (MHS or MHS Opponents), so the coach picks that on import.
 */

export const HUDL_MAP: Partial<Record<StatField, string>> = {
  jersey_number: "#", name: "Athletes", minutes: "MINS", pts: "PF", fgm: "FGM", fga: "FGA",
  fg3m: "3FGM", fg3a: "3FGA", ftm: "FTM", fta: "FTA", oreb: "OREB", dreb: "DREB", reb: "REB",
  ast: "AST", stl: "STL", blk: "BLK", tov: "TO", pf: "FOUL", plus_minus: "+/-",
};

export type HudlTitle = { ourAbbr: string; opponent: string; location: "home" | "away"; group: string; statType: string };

/** "MHS @ McAllen — All Athletes — Averages" -> parts. */
export function parseHudlTitle(line: string): HudlTitle | null {
  const parts = line.split(/\s+—\s+/);
  if (parts.length < 3) return null;
  const m = /^(.*?)\s+(vs\.?|@)\s+(.*)$/.exec(parts[0].trim());
  if (!m) return null;
  return { ourAbbr: m[1].trim(), opponent: m[3].trim(), location: m[2] === "@" ? "away" : "home",
    group: parts[1].trim(), statType: parts[parts.length - 1].trim() };
}

export type HudlCsv = { title: HudlTitle; headers: string[]; rows: Record<string, string>[]; gp: number };

export function parseHudlCsv(text: string): HudlCsv | null {
  const grid = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: false }).data;
  if (grid.length < 3) return null;
  const title = parseHudlTitle(String(grid[0]?.[0] ?? "").trim());
  const head = grid[1] ?? [];
  const byAthlete = head[0] === "#" && head[1] === "Athletes";
  const overall = head[0] === "Games";
  if (!title || (!byAthlete && !overall) || !head.includes("FGM")) return null;

  // Keep the first column of each name; spacer columns are "0".
  const keep = head.map((h, i) => (h && h !== "0" && head.indexOf(h) === i ? i : -1)).filter((i) => i >= 0);
  const headers = keep.map((i) => head[i]);
  const rows: Record<string, string>[] = [];
  let gp = 0;
  for (const r of grid.slice(2)) {
    if (!r.some((c) => c && c !== "0")) { if (overall) break; continue; }
    const row = Object.fromEntries(keep.map((i) => [head[i], String(r[i] ?? "").trim()]));
    gp = Math.max(gp, Number(row.GP) || 0);
    if (overall) {
      if (row.Games !== "Overall") continue;
      // The team's whole-game line: stored like a Tally "Team only" line.
      rows.push({ ...row, "#": "", Athletes: "Team only" });
      break;
    }
    rows.push(row);
  }
  if (overall) headers.unshift("#", "Athletes");
  return { title, headers, rows, gp };
}
