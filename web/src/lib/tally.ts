import Papa from "papaparse";
import { HUDL_MAP, parseHudlCsv } from "./hudl";

/** Box score fields we store. Keys match player_game_stats columns. */
export const STAT_FIELDS = [
  "jersey_number", "name", "minutes", "pts", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta",
  "oreb", "dreb", "reb", "ast", "stl", "blk", "tov", "pf", "plus_minus",
] as const;
export type StatField = (typeof STAT_FIELDS)[number];

export const FIELD_LABELS: Record<StatField, string> = {
  jersey_number: "#", name: "Player", minutes: "MIN", pts: "PTS", fgm: "FGM", fga: "FGA",
  fg3m: "3PM", fg3a: "3PA", ftm: "FTM", fta: "FTA", oreb: "OREB", dreb: "DREB", reb: "REB",
  ast: "AST", stl: "STL", blk: "BLK", tov: "TO", pf: "PF", plus_minus: "+/-",
};

// Header spellings seen in Tiger Tally, Hudl and hand-made sheets. Compared after normalize().
const ALIASES: Record<StatField, string[]> = {
  jersey_number: ["#", "no", "num", "number", "jersey", "jerseynumber", "jersey#", "jerseyno", "uniform", "uni"],
  name: ["player", "name", "playername", "athlete", "fullname", "players"],
  minutes: ["min", "mins", "minutes", "mp"],
  pts: ["pts", "points", "pt", "tp", "totalpoints"],
  fgm: ["fgm", "fgmade", "fieldgoalsmade", "fg", "fgma", "fgm-a", "fieldgoals"],
  fga: ["fga", "fgatt", "fieldgoalsattempted", "fieldgoalattempts", "fgattempts"],
  fg3m: ["3pm", "3p", "3pt", "3fg", "3fgm", "3ptm", "3pmade", "fg3m", "threesmade", "3pfgm", "3ptfgm", "3ptmade", "3ptfg", "3pointers", "3pointfg"],
  fg3a: ["3pa", "3fga", "3pta", "3patt", "fg3a", "threesattempted", "3pfga", "3ptfga", "3ptatt", "3ptattempts", "3pointattempts"],
  ftm: ["ftm", "ft", "ftmade", "freethrowsmade", "freethrows"],
  fta: ["fta", "ftatt", "freethrowsattempted", "ftattempts", "freethrowattempts"],
  oreb: ["oreb", "or", "orb", "offreb", "offensiverebounds"],
  dreb: ["dreb", "dr", "drb", "defreb", "defensiverebounds"],
  reb: ["reb", "rebs", "tr", "trb", "totreb", "rebounds", "totalrebounds"],
  ast: ["ast", "a", "assists", "asst"],
  stl: ["stl", "st", "steals", "stls"],
  blk: ["blk", "bs", "blocks", "blks"],
  tov: ["to", "tov", "turnovers", "tos"],
  pf: ["pf", "fouls", "f", "personalfouls"],
  plus_minus: ["+/-", "plusminus", "pm", "+-"],
};

const normalize = (h: string) => h.toLowerCase().replace(/[\s_.\-()]/g, "").replace("three", "3");

/** Guess which CSV column feeds each stat field. Coach can change it before saving. */
export function guessColumnMap(headers: string[]): Partial<Record<StatField, string>> {
  // Hudl's stats export: fixed columns, and its PF is points, not fouls.
  if (headers[0] === "#" && headers[1] === "Athletes" && headers.includes("3FGM") && headers.includes("FOUL")) {
    return Object.fromEntries(Object.entries(HUDL_MAP).filter(([, h]) => headers.includes(h!)));
  }
  const map: Partial<Record<StatField, string>> = {};
  const used = new Set<string>();
  for (const field of STAT_FIELDS) {
    const wanted = ALIASES[field].map(normalize);
    const hit = headers.find((h) => !used.has(h) && wanted.includes(normalize(h)));
    if (hit) { map[field] = hit; used.add(hit); }
  }
  return map;
}

export type ParsedRow = Partial<Record<StatField, string | number | null>> & {
  side: "us" | "opp";
  is_team_total: boolean;
  extra: Record<string, string>;
};

const num = (v: unknown): number | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === "" || s === "-") return null;
  if (/^\d+:\d{2}$/.test(s)) { const [m, sec] = s.split(":").map(Number); return Math.round((m + sec / 60) * 10) / 10; }
  const n = Number(s.replace(/[^\d.\-+]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** "5-11" style made-attempted cells, as Hudl and some Tally exports use. */
function splitMadeAtt(row: Record<string, string>, map: Partial<Record<StatField, string>>, made: StatField, att: StatField) {
  const col = map[made];
  if (!col || map[att]) return null;
  const m = /^\s*(\d+)\s*[-/]\s*(\d+)\s*$/.exec(row[col] ?? "");
  return m ? { made: Number(m[1]), att: Number(m[2]) } : null;
}

export type TallySection = { headers: string[]; rows: Record<string, string>[] };
export type TallyReport = { meta: Record<string, string>; sections: Record<string, TallySection> };

const clean = (v: unknown) => String(v ?? "").trim().replace(/^'/, ""); // Excel guard: '-2, '+/-

/**
 * Tiger Tally "postgame review" CSV: a few "Key","Value" lines, then blank-line separated
 * sections. Each section is an optional ALL-CAPS title row, a header row, then data rows.
 * The first table (the box score) has no title.
 */
export function parseTallyReport(text: string): TallyReport | null {
  const body = text.replace(/^\uFEFF/, "");
  if (!/^"?TIGER TALLY/i.test(body.trimStart())) return null;
  const grid = Papa.parse<string[]>(body, { skipEmptyLines: false }).data.map((r) => r.map(clean));
  const meta: Record<string, string> = {};
  const sections: Record<string, TallySection> = {};
  let i = 1; // skip the report title
  for (; i < grid.length && grid[i].some(Boolean); i++) if (grid[i][0]) meta[grid[i][0]] = grid[i][1] ?? "";
  while (i < grid.length) {
    while (i < grid.length && !grid[i].some(Boolean)) i++;
    if (i >= grid.length) break;
    const filled = grid[i].filter(Boolean);
    let title = "BOX SCORE";
    if (filled.length === 1 && grid[i][0] === grid[i][0].toUpperCase()) { title = grid[i][0]; i++; }
    if (i >= grid.length || !grid[i].some(Boolean)) { sections[title] = { headers: [], rows: [] }; continue; }
    const headers = grid[i++];
    const rows: Record<string, string>[] = [];
    for (; i < grid.length && grid[i].some(Boolean); i++) {
      rows.push(Object.fromEntries(headers.map((h, k) => [h, grid[i][k] ?? ""])));
    }
    sections[sections[title] ? `${title} 2` : title] = { headers, rows };
  }
  return { meta, sections };
}

export function parseCsv(text: string) {
  const report = parseTallyReport(text);
  if (report) {
    const box = report.sections["BOX SCORE"] ?? { headers: [], rows: [] };
    return { headers: box.headers, rows: box.rows, errors: [], report, hudl: null };
  }
  const hudl = parseHudlCsv(text);
  if (hudl) return { headers: hudl.headers, rows: hudl.rows, errors: [], report: null, hudl };
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim(),
  });
  return { headers: res.meta.fields ?? [], rows: res.data, errors: res.errors, report: null, hudl: null };
}

/**
 * Turn CSV rows into box score lines.
 * A "Team"/"Opponent" column or a section row like "McAllen" switches side to opp.
 * Rows named "Total(s)" or "TEAM TOTAL" become team totals; "Team only" lines are team stats
 * not credited to a player (opponents tracked as team only have just this line).
 */
export function toStatRows(
  rows: Record<string, string>[],
  map: Partial<Record<StatField, string>>,
  opts: { ourNames: string[]; sideColumn?: string; forceSide?: "us" | "opp"; /** Scouting games: this team is "opp" and anyone else is "us". */ oppName?: string },
): ParsedRow[] {
  const ours = opts.ourNames.map((s) => s.toLowerCase());
  const scouted = opts.oppName?.toLowerCase().trim();
  const sideOf = (v: string): "us" | "opp" => {
    if (scouted) return v && (v.includes(scouted) || scouted.includes(v)) ? "opp" : "us";
    return ours.some((o) => v.includes(o)) ? "us" : "opp";
  };
  let side: "us" | "opp" = scouted ? "opp" : "us";
  const out: ParsedRow[] = [];
  for (const row of rows) {
    if (opts.sideColumn) {
      const v = (row[opts.sideColumn] ?? "").toLowerCase();
      if (v) side = v === "us" || v === "home" ? "us" : sideOf(v);
    }
    let name = map.name ? (row[map.name] ?? "").trim() : firstLast(row);
    let jersey = map.jersey_number ? (row[map.jersey_number] ?? "").replace(/^#/, "").trim() : "";
    const tagged = /^#\s*(\d{1,3})\s+(.+)$/.exec(name); // Tally writes players as "#2 Pep"
    if (tagged && !jersey) { jersey = tagged[1]; name = tagged[2].trim(); }
    const teamOnly = /^team\s*only$/i.test(name); // stats credited to the team, not a player
    const statCols = STAT_FIELDS.filter((f) => f !== "name" && f !== "jersey_number" && map[f]);
    const hasStats = statCols.some((f) => num(row[map[f]!]) !== null)
      || !!splitMadeAtt(row, map, "fgm", "fga");

    // A row with a name but no numbers is a section header (e.g. "McAllen").
    if (!hasStats) {
      if (name && !jersey) side = sideOf(name.toLowerCase());
      continue;
    }
    const lname = name.toLowerCase();
    const isTotal = /^(team\s*)?totals?$/.test(lname);
    const parsed: ParsedRow = {
      side: opts.forceSide ?? side, is_team_total: isTotal, extra: {}, name: teamOnly ? "Team" : name || null, jersey_number: jersey || null,
    };
    for (const f of statCols) parsed[f] = num(row[map[f]!]);
    if (teamOnly && statCols.every((f) => !parsed[f])) continue; // empty "Team only" line
    for (const [made, att] of [["fgm", "fga"], ["fg3m", "fg3a"], ["ftm", "fta"]] as const) {
      const s = splitMadeAtt(row, map, made, att);
      if (s) { parsed[made] = s.made; parsed[att] = s.att; }
    }
    if (parsed.fgm == null && parsed.fga == null) {
      // Files with 2PT and 3PT columns but no FG column (some Hudl exports).
      const two = twoPointers(row);
      if (two) { parsed.fgm = two.made + Number(parsed.fg3m ?? 0); parsed.fga = two.att + Number(parsed.fg3a ?? 0); }
    }
    if (parsed.reb == null && (parsed.oreb != null || parsed.dreb != null)) {
      parsed.reb = Number(parsed.oreb ?? 0) + Number(parsed.dreb ?? 0);
    }
    const mapped = new Set(Object.values(map));
    for (const [k, v] of Object.entries(row)) if (!mapped.has(k) && k !== opts.sideColumn && v) parsed.extra[k] = v;
    out.push(parsed);
  }
  return out;
}

/** "First Name" + "Last Name" columns when there is no single name column. */
function firstLast(row: Record<string, string>) {
  const get = (keys: string[]) => Object.entries(row).find(([k]) => keys.includes(normalize(k)))?.[1]?.trim() ?? "";
  return [get(["first", "firstname", "fname"]), get(["last", "lastname", "lname", "surname"])].filter(Boolean).join(" ");
}

/** Two-point made-attempted from "2PM"/"2PA" or a "2PT" "4-9" cell. */
function twoPointers(row: Record<string, string>) {
  const byKey = new Map(Object.entries(row).map(([k, v]) => [normalize(k), String(v ?? "").trim()]));
  const pick = (keys: string[]) => keys.map((k) => byKey.get(k)).find((v) => v != null && v !== "");
  const m = pick(["2pm", "2ptm", "2fgm", "2pfgm", "2ptfgm", "2ptmade"]);
  const a = pick(["2pa", "2pta", "2fga", "2pfga", "2ptfga", "2ptatt"]);
  if (m != null && a != null && /^\d+$/.test(m) && /^\d+$/.test(a)) return { made: Number(m), att: Number(a) };
  const both = /^(\d+)\s*[-/]\s*(\d+)$/.exec(pick(["2pt", "2p", "2fg", "2ptfg", "2pointers"]) ?? "");
  return both ? { made: Number(both[1]), att: Number(both[2]) } : null;
}

/** Points per side, counting player lines only (team total rows are a cross-check). */
export function sideTotals(rows: ParsedRow[]) {
  const pts = (side: "us" | "opp") => {
    const lines = rows.filter((r) => r.side === side);
    const players = lines.filter((r) => !r.is_team_total);
    // Opponents are often logged "team only": then the team row is the total.
    return (players.length ? players : lines).reduce((s, r) => s + Number(r.pts ?? 0), 0);
  };
  return { us: pts("us"), opp: pts("opp") };
}

// ---------- Coach cuts (the old Tiger Film Room export) ----------

export type CoachCut = { t: number; title: string; note: string; stars: number; file?: string; player?: string; pts?: number | null };

/** Reads the old app's {name, rows:[{file,t,s,k,p,pts,n}]} JSON. */
export function parseCoachCuts(text: string): { name: string; cuts: CoachCut[] } {
  const data = JSON.parse(text);
  const rows: unknown[] = Array.isArray(data) ? data : data.rows;
  if (!Array.isArray(rows)) throw new Error("No rows found in this file.");
  const cuts = rows.map((r) => {
    const o = r as Record<string, unknown>;
    const t = Number(o.t ?? o.time ?? o.start);
    if (!Number.isFinite(t)) throw new Error("A row is missing its time (t).");
    return {
      t,
      title: String(o.k ?? o.title ?? "Coach cut"),
      note: String(o.n ?? o.note ?? ""),
      stars: Number(o.s ?? 0) || 0,
      file: o.file ? String(o.file) : undefined,
      player: o.p ? String(o.p) : undefined,
      pts: o.pts === "" || o.pts == null ? null : Number(o.pts),
    };
  });
  return { name: String(data.name ?? "Coach cuts"), cuts };
}
