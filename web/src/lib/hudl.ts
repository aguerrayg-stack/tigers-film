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

export type HudlCsv = {
  title: HudlTitle; headers: string[]; rows: Record<string, string>[]; gp: number;
  kind: "athletes" | "overall" | "gamelog" | "lineups";
  /** Game log files say the result, so the team and the date are known. */
  side?: "us" | "opp"; date?: string | null;
};

/** "Nov 14" -> "2026-11-14": Aug-Dec in the season's first year, Jan-Jul in the next. */
export function seasonDate(md: string, seasonStartYear = defaultSeasonYear()) {
  const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/.exec(md.trim());
  if (!m) return null;
  const mo = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[1].toLowerCase());
  if (mo < 0) return null;
  const y = mo >= 7 ? seasonStartYear : seasonStartYear + 1;
  return `${y}-${String(mo + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}
function defaultSeasonYear() { const d = new Date(); return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; }

export function parseHudlCsv(text: string): HudlCsv | null {
  const grid = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: false }).data;
  if (grid.length < 3) return null;
  const title = parseHudlTitle(String(grid[0]?.[0] ?? "").trim());
  const head = grid[1] ?? [];
  const byAthlete = head[0] === "#" && head[1] === "Athletes";
  const overall = head[0] === "Games";
  const gamelog = head[0] === "Date" && head.includes("Result");
  if (title && head[0] === "Lineup") return { title, headers: head, rows: [], gp: 0, kind: "lineups" };
  if (!title || (!byAthlete && !overall && !gamelog) || !head.includes("FGM")) return null;

  // Keep the first column of each name; spacer columns are "0".
  const keep = head.map((h, i) => (h && h !== "0" && head.indexOf(h) === i ? i : -1)).filter((i) => i >= 0);
  const headers = keep.map((i) => head[i]);
  const rows: Record<string, string>[] = [];
  let gp = 0;
  for (const r of grid.slice(2)) {
    if (!r.some((c) => c && c !== "0")) { if (overall) break; continue; }
    const row = Object.fromEntries(keep.map((i) => [head[i], String(r[i] ?? "").trim()]));
    gp = Math.max(gp, Number(row.GP) || 0);
    if (gamelog) {
      // One row per game: "Nov 14, vs Edcouch-Elsa, L 45-47". PF is the points of whichever
      // side was exported, so the result tells us which team this line is.
      const res = /^([WLT])\s+(\d+)\s*-\s*(\d+)$/.exec(row.Result ?? "");
      const side = res ? (Number(row.PF) === Number(res[2]) ? "us" : Number(row.PF) === Number(res[3]) ? "opp" : undefined) : undefined;
      rows.push({ ...row, "#": "", Athletes: "Team only" });
      return { title, headers: ["#", "Athletes", ...headers], rows, gp: 1, kind: "gamelog", side, date: seasonDate(row.Date ?? "") };
    }
    if (overall) {
      if (row.Games !== "Overall") continue;
      // The team's whole-game line: stored like a Tally "Team only" line.
      rows.push({ ...row, "#": "", Athletes: "Team only" });
      break;
    }
    rows.push(row);
  }
  if (overall) headers.unshift("#", "Athletes");
  return { title, headers, rows, gp, kind: overall ? "overall" : "athletes" };
}
