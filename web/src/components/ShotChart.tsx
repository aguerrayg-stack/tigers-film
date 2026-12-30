"use client";

import { useRef, useState } from "react";
import { COURT, FINE_LABEL, ZONES, ZONE_LABEL, fmtPct, type FilmShot, type LocShot, type MA, type Zone, type ZoneTotals } from "@/lib/shots";
import { areasOfShots, pps, spotsOf } from "@/lib/shotAreas";
import { INSIDE, PAINT, SHORT, W, ZONE_SHAPES, sx, sy } from "@/lib/zones";

/*
 * Half-court shot chart, basket at the top. Each spot shows FG% and made-attempted, and is
 * colored by points per shot, so a 33% three and a 50% two look the same. "Every shot" swaps
 * the numbers for a dot per attempt.
 */

const FULL = COURT.halfCourtY - COURT.baselineY;     // 47 ft
const FT = sy(COURT.ftLineY);

// Points per shot, dim to bright.
const BANDS = [
  { max: 0.5, fill: "#2c2a3a", ink: "#ffffff", label: "under 0.5" },
  { max: 0.8, fill: "#6b3c1c", ink: "#ffffff", label: "0.5 to 0.8" },
  { max: 1, fill: "#b35c14", ink: "#ffffff", label: "0.8 to 1.0" },
  { max: Infinity, fill: "#ff6b1f", ink: "#0b0b0d", label: "1.0 and up" },
];
/** Points from a zone, as a share of the zone with the most. */
const HEAT = [
  { over: 0.66, fill: "#ff6b1f", ink: "#0b0b0d", label: "Most points" },
  { over: 0.33, fill: "#b35c14", ink: "#ffffff", label: "Some" },
  { over: 0, fill: "#6b3c1c", ink: "#ffffff", label: "A few" },
];
const EMPTY = { fill: "#1a1a1f", ink: "rgba(255,255,255,0.5)" };
const band = (x: MA | undefined, points: number) => {
  const p = x ? pps(x, points) : null;
  return p == null ? EMPTY : BANDS.find((b) => p < b.max)!;
};

type Shape = { key: string; name: string; d: string; points: number; at: [number, number]; small?: boolean };
/** Games with only a box score: the three zones the Tally counts. */
const zoneShapes = (h: number): (Shape & { key: Zone })[] => [
  { key: "three", name: ZONE_LABEL.three, d: `M0 0 H${W} V${h} H0 Z`, points: 3, at: [0, 23] },
  { key: "mid", name: ZONE_LABEL.mid, d: INSIDE, points: 2, at: [-12.2, 6] },
  { key: "rim", name: ZONE_LABEL.rim, d: PAINT, points: 2, at: [0, 5] },
];

export default function ShotChart({ zones, shots = [], attempts = [], zoneShots, unknown2a = 0, title, minShots = 1, makesOnly = false, onPlace, placing = false, selected, onSelect }: {
  zones: ZoneTotals; shots?: FilmShot[]; unknown2a?: number; title?: string;
  /** Spots with fewer shots than this stay gray, so 1 for 2 doesn't look like a strength. */ minShots?: number;
  /** The misses aren't known: count makes and points, and color by points, instead of a shooting percentage. */ makesOnly?: boolean;
  /** Every attempt with its spot (made and missed), e.g. from the Tiger Tally app. Drawn as dots. */
  attempts?: LocShot[];
  /** Attempts to count by spot (defaults to attempts); may include Hudl zone counts, which have no real spot. */
  zoneShots?: LocShot[];
  /** Coach is placing a shot: a click on the court reports its spot in court feet. */
  onPlace?: (x: number, y: number) => void; placing?: boolean;
  selected?: string | null; onSelect?: (id: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<"zones" | "dots">("zones");
  const [hover, setHover] = useState<{ area?: string; shot?: FilmShot; att?: LocShot } | null>(null);
  // The same basket can be placed on film and in the Tally, so film dots show only when they can be tapped or there is nothing else.
  const placed = onSelect || !attempts.length ? shots.filter((s) => s.x != null && s.y != null) : [];
  const canDot = attempts.length + placed.length > 0;
  const dots = placing || !!selected || (view === "dots" && canDot);
  const H = placing ? FULL : dots ? Math.min(FULL, Math.max(SHORT, ...[...attempts, ...placed].map((a) => sy(Number(a.y)) + 1))) : SHORT;
  // A season of shots (hundreds) gets smaller marks so they don't pile up.
  const dense = attempts.length > 300 ? 0.55 : attempts.length > 120 ? 0.75 : 1;

  const counted = zoneShots ?? attempts;
  const areas = areasOfShots(counted);
  const shapes: { s: Shape; x: MA | undefined }[] = counted.length
    ? ZONE_SHAPES.map((z) => ({ s: { key: z.id, name: z.name, d: z.d(H), points: z.points, at: z.at, small: z.small }, x: areas.get(z.id) }))
    : zoneShapes(H).map((s) => ({ s, x: zones[s.key] }));
  const total = ZONES.reduce((n, z) => n + zones[z].a, 0) + unknown2a;
  const off = total - (counted.length || total - unknown2a);

  function click(e: React.MouseEvent<SVGSVGElement>) {
    if (!placing || !onPlace || !svg.current) return;
    const pt = svg.current.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.current.getScreenCTM()!.inverse());
    const x = Math.round((p.x - COURT.halfWidth) * 10) / 10;
    const y = Math.round((p.y + COURT.baselineY) * 10) / 10;
    if (Math.abs(x) <= COURT.halfWidth && y >= COURT.baselineY && y <= COURT.halfCourtY) onPlace(x, y);
  }

  const attTip = (a: LocShot) => `${a.jersey ? `#${a.jersey} ${a.player_name ?? ""}`.trim() : "Team"} · ${a.made ? "made" : "missed"} ${a.points} · ${a.zone ? FINE_LABEL[a.zone] : ""}${a.period ? ` · Q${a.period}` : ""}${a.clock_s != null ? ` ${Math.floor(a.clock_s / 60)}:${String(a.clock_s % 60).padStart(2, "0")}` : ""}`;
  const over = shapes.find(({ s }) => s.key === hover?.area);
  const tip = hover?.att ? attTip(hover.att)
    : hover?.shot ? `${hover.shot.label} · ${hover.shot.points}-pointer${hover.shot.period ? ` · Q${hover.shot.period}` : ""}`
    : over?.x?.a && makesOnly ? `${over.s.name}: ${over.x.m} made, ${over.x.m * over.s.points} points`
    : over?.x?.a ? `${over.s.name}: ${over.x.m}-${over.x.a}, ${pps(over.x, over.s.points)!.toFixed(2)} points per shot` : null;
  const most = Math.max(1, ...shapes.map(({ s, x }) => (x?.m ?? 0) * s.points));
  const color = (s: Shape, x: MA | undefined) => (!x || x.a < minShots ? EMPTY : !makesOnly ? band(x, s.points) : HEAT.find((h) => (x.m * s.points) / most > h.over) ?? EMPTY);
  const line = { fill: "none", stroke: "var(--background)", strokeWidth: 0.35, pointerEvents: "none" as const };

  return (
    <figure className="space-y-2.5">
      {(title || canDot) && (
        <div className="flex flex-wrap items-center gap-2">
          {title && <figcaption className="font-semibold">{title}</figcaption>}
          {canDot && (
            <div className="ml-auto flex rounded-lg bg-panel p-0.5 text-sm" role="group" aria-label="What the chart shows">
              {([["zones", "Zones"], ["dots", "Every shot"]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={dots === (k === "dots")} disabled={placing}
                  onClick={() => { setView(k); if (k === "zones" && selected) onSelect?.(""); }}
                  className={`seg py-1 ${dots === (k === "dots") ? "seg-on" : ""}`}>{label}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="relative">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`${title ?? "Shot chart"}: ${shapes.filter(({ x }) => x?.a).map(({ s, x }) => `${s.name} ${x!.m} of ${x!.a}`).join(", ")}`}
          className={`w-full rounded-2xl ${placing ? "cursor-crosshair" : ""}`} onClick={click} onMouseLeave={() => setHover(null)}>
          {shapes.map(({ s, x }) => (
            <path key={s.key} d={s.d} fill={dots ? EMPTY.fill : color(s, x).fill} stroke={dots ? "none" : "var(--background)"} strokeWidth={0.35}
              onMouseEnter={() => setHover({ area: s.key })} />
          ))}
          {dots ? (
            <g fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth={0.16} pointerEvents="none">
              <path d={INSIDE} /><path d={PAINT} />
              <path d={`M${sx(-COURT.ftCircleR)} ${FT} a${COURT.ftCircleR} ${COURT.ftCircleR} 0 0 0 ${COURT.ftCircleR * 2} 0`} />
              {placing && <path d={`M${sx(-6)} ${FULL} a6 6 0 0 1 12 0`} />}
            </g>
          ) : <path d={INSIDE} {...line} />}
          {dots && <g pointerEvents="none" fill="none" stroke="rgba(255,255,255,0.7)">
            <line x1={sx(-COURT.backboardHalf)} x2={sx(COURT.backboardHalf)} y1={sy(COURT.backboardY)} y2={sy(COURT.backboardY)} strokeWidth={0.25} />
            <circle cx={sx(0)} cy={sy(0)} r={COURT.rimR} stroke="var(--accent)" strokeWidth={0.22} />
          </g>}
          {dots && attempts.filter((a) => !a.made).map((a) => {
            const cx = sx(Number(a.x)), cy = sy(Number(a.y)), d = 0.5 * dense;
            return (
              <g key={a.id} onMouseEnter={() => setHover({ att: a })}>
                <path d={`M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}`} stroke="#93a1ba" strokeWidth={0.24} strokeLinecap="round" />
                <circle cx={cx} cy={cy} r={1} fill="transparent" />
              </g>
            );
          })}
          {dots && attempts.filter((a) => a.made).map((a) => (
            <circle key={a.id} cx={sx(Number(a.x))} cy={sy(Number(a.y))} r={0.6 * dense} fill="var(--accent)" stroke="var(--background)" strokeWidth={0.15}
              onMouseEnter={() => setHover({ att: a })} />
          ))}
          {dots && placed.map((s) => (
            <circle key={s.id} cx={sx(s.x!)} cy={sy(s.y!)} r={selected === s.id ? 1.15 : 0.85}
              fill="var(--accent-2)" stroke="var(--background)" strokeWidth={0.3} className="cursor-pointer"
              onMouseEnter={() => setHover({ shot: s })}
              onClick={(e) => { if (!placing) { e.stopPropagation(); onSelect?.(s.id); } }} />
          ))}
          {!dots && (
            <g pointerEvents="none" textAnchor="middle" style={{ fontVariantNumeric: "tabular-nums" }}>
              {shapes.filter(({ x }) => x?.a).map(({ s, x }) => (
                <g key={s.key} fill={x!.a >= minShots ? color(s, x).ink : "rgba(255,255,255,0.8)"}>
                  <text x={sx(s.at[0])} y={sy(s.at[1])} fontSize={s.small ? 2 : 2.6} fontWeight={700}>{makesOnly ? x!.m : fmtPct(x!)}</text>
                  <text x={sx(s.at[0])} y={sy(s.at[1]) + 1.9} fontSize={1.45}>{makesOnly ? `${x!.m * s.points} pts` : `${x!.m}-${x!.a}`}</text>
                </g>
              ))}
            </g>
          )}
        </svg>
        {tip && <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-background/95 px-2 py-1 text-xs">{tip}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/65">
        {dots ? (
          <>
            {attempts.length > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-accent" />Made</span>}
            {attempts.length > 0 && <span className="inline-flex items-center gap-1.5"><span className="leading-none text-white">×</span>Missed</span>}
            {placed.length > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-accent-2" />Made, on film</span>}
          </>
        ) : makesOnly ? (
          <>
            <span>Made baskets by zone</span>
            {[...HEAT].reverse().map((h) => <span key={h.label} className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm" style={{ background: h.fill }} />{h.label}</span>)}
          </>
        ) : (
          <>
            <span>Points per shot</span>
            {BANDS.map((b) => <span key={b.label} className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm" style={{ background: b.fill }} />{b.label}</span>)}
            {shapes.some(({ x }) => x?.a && x.a < minShots) && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm border border-line" style={{ background: EMPTY.fill }} />under {minShots} shots</span>}
          </>
        )}
        {off > 0 && <span className="ml-auto">{off} more shot{off === 1 ? " has" : "s have"} no spot</span>}
      </div>
    </figure>
  );
}

/** The same numbers as a list, so nothing depends on reading the colors. */
export function SpotBars({ zones, shots = [] }: { zones: ZoneTotals; shots?: LocShot[] }) {
  const spots = spotsOf(zones, shots);
  const max = Math.max(1.2, ...spots.map((s) => s.pps));
  if (!spots.length) return <p className="muted">No shots counted yet.</p>;
  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-left text-xs text-white/60">
        <tr><th className="pb-1.5 font-normal whitespace-nowrap">Points per shot</th><th /><th /><th className="pb-1.5 text-right font-normal">Made</th></tr>
      </thead>
      <tbody>
        {spots.map((s) => (
          <tr key={s.key} className="border-t border-line">
            <td className="py-1.5 pr-3 whitespace-nowrap">{s.label}</td>
            <td className="w-full"><span className="block h-2 rounded-full bg-white/5"><span className="block h-2 rounded-full" style={{ width: `${Math.max(2, (s.pps / max) * 100)}%`, background: s.pps < 0.5 ? "#6d6a86" : band(s, s.points).fill }} /></span></td>
            <td className="px-3 text-right font-bold">{s.pps.toFixed(2)}</td>
            <td className="text-right whitespace-nowrap text-white/70">{s.m}-{s.a}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
