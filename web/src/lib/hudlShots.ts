import { emptyZones, FINE_TO_ZONE, type FineZone, type LocShot, type ZoneTotals } from "./shots";
import { parseHudlTitle, type HudlTitle } from "./hudl";

/*
 * Hudl shot chart PDFs (Reports > Shot Chart > Print > Save as PDF).
 *
 * Hudl splits the half court into 14 zones, basket at the top, and prints "made/attempted"
 * in each zone that had a shot. "Group by Overall" prints one big chart; "Group by Athlete"
 * prints a grid of small charts, three across, each under the player's name ("#4 Joseph Carr").
 * The PDF has no zone names, so each number is placed by where it sits on its chart.
 */

/** Hudl's zones: where its made/attempted label sits, as a fraction of the chart (width, height). */
export const HUDL_ZONES: { id: string; fine: FineZone; fx: number; fy: number }[] = [
  { id: "corner3_left", fine: "corner3", fx: 0.075, fy: 0.304 },
  { id: "baseline_left", fine: "midrange", fx: 0.243, fy: 0.198 },
  { id: "paint_top_left", fine: "rim", fx: 0.418, fy: 0.198 },
  { id: "paint_top_right", fine: "rim", fx: 0.58, fy: 0.198 },
  { id: "baseline_right", fine: "midrange", fx: 0.755, fy: 0.198 },
  { id: "corner3_right", fine: "corner3", fx: 0.923, fy: 0.304 },
  { id: "paint_low_left", fine: "paint", fx: 0.418, fy: 0.504 },
  { id: "paint_low_right", fine: "paint", fx: 0.58, fy: 0.504 },
  { id: "wing_mid_left", fine: "midrange", fx: 0.245, fy: 0.554 },
  { id: "wing_mid_right", fine: "midrange", fx: 0.755, fy: 0.554 },
  { id: "top_key", fine: "midrange", fx: 0.499, fy: 0.773 },
  { id: "wing3_left", fine: "wing3", fx: 0.156, fy: 0.847 },
  { id: "wing3_right", fine: "wing3", fx: 0.843, fy: 0.847 },
  { id: "top3", fine: "top3", fx: 0.499, fy: 0.964 },
];
const ASPECT = 1.5;                 // chart width / height
const ATHLETE_W = 0.3067;           // small chart width as a share of the page width
const DEFAULT_K = { team: 0.064, athlete: 0.074 }; // gap from the label above to the chart, in chart widths

export type TextItem = { str: string; x: number; y: number; w: number; h: number }; // y = top, from page top
export type HudlCell = { zone: string; fine: FineZone; m: number; a: number };
export type HudlChart = { label: string; jersey: string | null; name: string | null; cells: HudlCell[] };
export type HudlShotDoc = {
  title: HudlTitle | null; date: string | null; layout: "team" | "athlete";
  charts: HudlChart[]; unplaced: number;
};

type Run = { text: string; x: number; y: number; x2: number; h: number; cy: number; cx: number };

/** Join items on the same line that touch into runs ("#4" "Joseph" "Carr" -> "#4 Joseph Carr"). */
function runs(items: TextItem[]): Run[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Run[] = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    const numeric = (t: string) => /^\d+(%|\/\d+)$/.test(t.trim());
    if (last && Math.abs(last.y - it.y) < 1.5 && it.x - last.x2 < 9 && !numeric(it.str) && !numeric(last.text)) {
      last.text += (it.x - last.x2 > 1 ? " " : "") + it.str.trim();
      last.x2 = it.x + it.w;
      last.cx = (last.x + last.x2) / 2;
    } else {
      out.push({ text: it.str.trim(), x: it.x, y: it.y, x2: it.x + it.w, h: it.h, cy: it.y + it.h / 2, cx: it.x + it.w / 2 });
    }
  }
  return out;
}

const isCell = (t: string) => /^\d+\/\d+$/.test(t);
const isPct = (t: string) => /^\d+%$/.test(t);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

type Box = { label: string; x0: number; w: number; top: number; cells: Run[] };

function nearest(fx: number, fy: number) {
  let best = HUDL_ZONES[0], d = Infinity;
  for (const z of HUDL_ZONES) {
    const dd = (z.fx - fx) ** 2 + ((z.fy - fy) / ASPECT) ** 2;
    if (dd < d) { d = dd; best = z; }
  }
  return { zone: best, d };
}

/** One gap (label to chart) for the whole document, fitted so the numbers land on Hudl's zones. */
function fitGap(boxes: Box[], prior: number) {
  let best = prior, cost = Infinity;
  for (let k = prior - 0.06; k <= prior + 0.06; k += 0.002) {
    let c = 0;
    for (const b of boxes) {
      const h = b.w / ASPECT, used = new Set<string>();
      for (const r of b.cells) {
        const { zone, d } = nearest((r.cx - b.x0) / b.w, (r.cy - (b.top + k * b.w)) / h);
        c += d + (used.has(zone.id) ? 0.05 : 0);
        used.add(zone.id);
      }
    }
    if (cost - c > 1e-9) { cost = c; best = k; }
  }
  return best;
}

/** Read one PDF's text items (all pages) into charts with Hudl zones. */
export function readHudlShotItems(pages: { width: number; items: TextItem[] }[]): HudlShotDoc {
  const year = new Date().getFullYear();
  let title: HudlTitle | null = null, date: string | null = null;
  let team = false;
  const boxes: Box[] = [];
  let unplaced = 0;

  for (const page of pages) {
    const rs = runs(page.items);
    for (const r of rs) {
      if (!title && r.text.includes("—")) title = parseHudlTitle(r.text);
      const dm = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})$/i.exec(r.text);
      if (dm && !date) {
        const mo = MONTHS.indexOf(dm[1].toLowerCase());
        // Season runs Nov to Mar: Jan-Jul dates belong to the next calendar year of a Nov start.
        const y = mo <= 6 && new Date().getMonth() >= 7 ? year + 1 : year;
        date = `${y}-${String(mo + 1).padStart(2, "0")}-${dm[2].padStart(2, "0")}`;
      }
    }
    team ||= rs.some((r) => r.text === "PPS" || r.text.endsWith(" PPS")) && rs.some((r) => /\bFGA\b/.test(r.text));
    const cells = rs.filter((r) => isCell(r.text));
    const labels = rs.filter((r) => r.y > 50 && !isCell(r.text) && !isPct(r.text) && !r.text.includes("—")
      && !/^(FG|FGA|eFG%|PPS|Shot Chart Report)$/.test(r.text) && !/^[\d.%]+$/.test(r.text)
      && !/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}$/i.test(r.text));

    if (team) {
      // One chart across the page, under the "MHS vs Opponent ... Dec 1" line.
      const head = labels.filter((l) => l.y < (cells[0]?.y ?? Infinity)).sort((a, b) => b.y - a.y)[0];
      const x0 = head ? head.x : 0;
      boxes.push({ label: "Team", x0, w: page.width - 2 * x0, top: head ? head.y + head.h : 80, cells });
      continue;
    }
    // Athlete grid: each name sits above its chart.
    const w = page.width * ATHLETE_W;
    const pageBoxes = labels.map((l) => ({ label: l.text, x0: l.x, w, top: l.y + l.h, cells: [] as Run[] }));
    for (const c of cells) {
      const owner = pageBoxes
        .filter((b) => c.cx >= b.x0 - 4 && c.cx <= b.x0 + b.w + 4 && c.cy > b.top && c.cy < b.top + (b.w / ASPECT) * 1.35)
        .sort((a, b) => b.top - a.top)[0];
      if (owner) owner.cells.push(c); else unplaced++;
    }
    boxes.push(...pageBoxes);
  }

  const k = fitGap(boxes.filter((b) => b.cells.length), team ? DEFAULT_K.team : DEFAULT_K.athlete);
  const charts: HudlChart[] = boxes.map((b) => {
    const h = b.w / ASPECT;
    const cells = b.cells.map((r) => {
      const { zone } = nearest((r.cx - b.x0) / b.w, (r.cy - (b.top + k * b.w)) / h);
      const [m, a] = r.text.split("/").map(Number);
      return { zone: zone.id, fine: zone.fine, m, a };
    });
    return { label: b.label, ...hudlWho(b.label), cells };
  });
  return { title, date, layout: team ? "team" : "athlete", charts, unplaced };
}

/**
 * Jersey and name from a Hudl chart label. "#4 Joseph Carr" has both; "#0 - Rio Hondo" (a player
 * Hudl knows only by number) has no name; "Unknown" has neither.
 */
export function hudlWho(label: string): { jersey: string | null; name: string | null } {
  const jm = /^#(\d{1,3})\s*(.*)$/.exec(label.trim());
  if (jm) return { jersey: jm[1], name: /^-\s|^-?$/.test(jm[2]) ? null : jm[2] };
  return { jersey: null, name: label === "Team" || /^unknown$/i.test(label.trim()) ? null : label };
}

/**
 * Hudl by-athlete shot charts read from the Hudl web report (Reports > Shot Chart, Group by
 * Athlete), saved as JSON: { format: "hudl-shot-zones", games: [{ date, opponent, location,
 * side: "us" | "opp", title, charts: [{ l: "#4 Joseph Carr", c: "1/2@0.580,0.196 ..." }] }] }.
 * Each "made/attempted@x,y" is a zone label's spot as a fraction of the chart.
 */
export type HudlZonesGame = { date: string; opponent: string; location?: string; side: "us" | "opp"; title?: string; charts: { l: string; c: string }[] };

export function isHudlZonesJson(json: unknown): json is { format: "hudl-shot-zones"; games: HudlZonesGame[] } {
  return !!json && typeof json === "object" && (json as { format?: string }).format === "hudl-shot-zones" && Array.isArray((json as { games?: unknown }).games);
}

export function docFromHudlZones(g: HudlZonesGame): HudlShotDoc {
  const charts: HudlChart[] = g.charts.map(({ l, c }) => ({
    label: l, ...hudlWho(l),
    cells: c.trim().split(/\s+/).filter(Boolean).map((t) => {
      const m = /^(\d+)\/(\d+)@([\d.]+),([\d.]+)$/.exec(t);
      if (!m) throw new Error(`bad Hudl zone "${t}" in ${l}`);
      const { zone } = nearest(Number(m[3]), Number(m[4]));
      return { zone: zone.id, fine: zone.fine, m: Number(m[1]), a: Number(m[2]) };
    }),
  }));
  return { title: g.title ? parseHudlTitle(g.title) : null, date: g.date, layout: "athlete", charts, unplaced: 0 };
}

/** A spot in court feet for each Hudl zone (chart is the full 50 ft width, 50/1.5 ft deep from the baseline). */
export function hudlZoneSpot(zoneId: string) {
  const z = HUDL_ZONES.find((h) => h.id === zoneId);
  if (!z) return null;
  // Hudl's label spot sits off its zone for these three; use a spot inside the zone.
  const fix: Record<string, [number, number]> = { corner3_left: [-23, 2], corner3_right: [23, 2], top_key: [0, 17] };
  if (fix[zoneId]) return { x: fix[zoneId][0], y: fix[zoneId][1], fine: z.fine };
  return { x: Math.round((z.fx - 0.5) * 50 * 10) / 10, y: Math.round((z.fy * (50 / ASPECT) - 5.25) * 10) / 10, fine: z.fine };
}

/**
 * One row per attempt for the shots table (source "hudl"), set at its zone's spot. Hudl only
 * knows the zone, so these rows are drawn as zone counts, never as dots.
 */
export function hudlShotRows(doc: HudlShotDoc, side: "us" | "opp") {
  const rows: { side: "us" | "opp"; jersey: string | null; player_name: string | null; made: boolean; points: number; x: number; y: number; zone: FineZone; source_id: string; extra: Record<string, unknown> }[] = [];
  doc.charts.forEach((c, ci) => {
    for (const cell of c.cells) {
      const spot = hudlZoneSpot(cell.zone);
      if (!spot) continue;
      for (let i = 0; i < cell.a; i++) {
        rows.push({
          side, jersey: c.jersey, player_name: c.name, made: i < cell.m, points: cell.fine.endsWith("3") ? 3 : 2,
          x: spot.x, y: spot.y, zone: cell.fine, source_id: `${side}:${ci}:${c.label}:${cell.zone}:${i}`,
          extra: { hudl_zone: cell.zone, approx: true, label: c.label },
        });
      }
    }
  });
  return rows;
}

/** Hudl zones that an earlier import kept on box score lines (extra.hudl_zones), as attempt rows. */
export function hudlShotsFromLines(gameId: string, lines: { id: string; side: "us" | "opp"; jersey_number: string | null; name: string | null; is_team_total: boolean; extra?: Record<string, unknown> | null }[]): LocShot[] {
  const out: LocShot[] = [];
  for (const l of lines) {
    const cells = l.extra?.hudl_zones as HudlCell[] | undefined;
    if (!Array.isArray(cells) || !cells.length) continue;
    const team = l.is_team_total || l.name === "Team" || l.name === "Team total";
    const doc: HudlShotDoc = { title: null, date: null, layout: "athlete", unplaced: 0,
      charts: [{ label: l.name ?? "", jersey: team ? null : l.jersey_number, name: team ? null : l.name, cells }] };
    hudlShotRows(doc, l.side).forEach((r, i) => out.push({ ...r, id: `${l.id}:${i}`, game_id: gameId, period: null, clock_s: null, source: "hudl" }));
  }
  return out;
}

/** Rim / mid / 3 totals from Hudl's zones. */
export function hudlZoneTotals(cells: HudlCell[]): ZoneTotals {
  const z = emptyZones();
  for (const c of cells) { const k = FINE_TO_ZONE[c.fine]; z[k].m += c.m; z[k].a += c.a; }
  return z;
}

/** Load a PDF in the browser and read its Hudl shot charts. */
export async function readHudlShotPdf(file: File): Promise<HudlShotDoc> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: { width: number; items: TextItem[] }[] = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push(await pageItems(await doc.getPage(p)));
  return readHudlShotItems(pages);
}

type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  getTextContent: () => Promise<{ items: unknown[] }>;
};

export async function pageItems(page: PdfPage) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: TextItem[] = [];
  for (const raw of tc.items) {
    const it = raw as { str?: string; transform?: number[]; width?: number; height?: number };
    if (!it.str || !it.transform) continue;
    const h = it.height || Math.abs(it.transform[3]) || 10;
    items.push({ str: it.str, x: it.transform[4], y: vp.height - it.transform[5] - h, w: it.width ?? 0, h });
  }
  return { width: vp.width, items };
}
