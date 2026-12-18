"use client";

import { useRef, useState } from "react";
import { COURT, ZONES, ZONE_LABEL, fmtPct, pct, type FilmShot, type MA, type Zone, type ZoneTotals } from "@/lib/shots";

/*
 * Half-court shot chart. Zones are shaded by FG% (one blue ramp, brighter = better) and
 * labelled with made-attempted. Placed shots show as dots. Basket at the top.
 */

const W = COURT.halfWidth * 2;                       // 50 ft
const H = COURT.halfCourtY - COURT.baselineY;        // 47 ft
const sx = (x: number) => x + COURT.halfWidth;
const sy = (y: number) => y - COURT.baselineY;

// FG% bands, dark to bright on the dark surface. Text ink flips on the bright steps.
const BANDS: { max: number; fill: string; ink: string; label: string }[] = [
  { max: 0.25, fill: "#0f4a96", ink: "#e8edf5", label: "< 25%" },
  { max: 0.35, fill: "#1b64be", ink: "#e8edf5", label: "25–34%" },
  { max: 0.45, fill: "#257de0", ink: "#ffffff", label: "35–44%" },
  { max: 0.55, fill: "#519ced", ink: "#0b1220", label: "45–54%" },
  { max: 2, fill: "#9dc8f7", ink: "#0b1220", label: "55%+" },
];
const NONE = { fill: "#18233a", ink: "rgba(232,237,245,0.55)" };
const band = (x: MA) => { const p = pct(x); return p == null ? NONE : BANDS.find((b) => p < b.max)!; };

const R = COURT.threeR, L = COURT.laneHalfWidth;
// Inside the 3-point line: corner lines from the baseline to rim level, then the arc.
const INSIDE = `M${sx(-R)} 0 L${sx(-R)} ${sy(0)} A${R} ${R} 0 0 0 ${sx(R)} ${sy(0)} L${sx(R)} 0 Z`;
const PAINT = `M${sx(-L)} 0 L${sx(-L)} ${sy(COURT.ftLineY)} L${sx(L)} ${sy(COURT.ftLineY)} L${sx(L)} 0 Z`;
const HALF = `M0 0 H${W} V${H} H0 Z`;
const REGION: Record<Zone, string> = {
  three: `${HALF} ${INSIDE}`,
  mid: `${INSIDE} ${PAINT}`,
  rim: PAINT,
};
// Where each zone's label sits (court feet).
const LABEL_AT: Record<Zone, [number, number]> = { rim: [0, 6.6], mid: [-12.6, 5.4], three: [0, 27] };

export default function ShotChart({ zones, shots = [], unknown2a = 0, title, onPlace, placing, selected, onSelect }: {
  zones: ZoneTotals; shots?: FilmShot[]; unknown2a?: number; title?: string;
  /** Coach is placing a shot: a click on the court reports its spot in court feet. */
  onPlace?: (x: number, y: number) => void; placing?: boolean;
  selected?: string | null; onSelect?: (id: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ zone?: Zone; shot?: FilmShot } | null>(null);
  const placed = shots.filter((s) => s.x != null && s.y != null);

  function click(e: React.MouseEvent<SVGSVGElement>) {
    if (!placing || !onPlace || !svg.current) return;
    const pt = svg.current.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.current.getScreenCTM()!.inverse());
    const x = Math.round((p.x - COURT.halfWidth) * 10) / 10;
    const y = Math.round((p.y + COURT.baselineY) * 10) / 10;
    if (Math.abs(x) <= COURT.halfWidth && y >= COURT.baselineY && y <= COURT.halfCourtY) onPlace(x, y);
  }

  const tip = hover?.shot
    ? `${hover.shot.label} · ${hover.shot.points}-pointer${hover.shot.period ? ` · Q${hover.shot.period}` : ""}`
    : hover?.zone
      ? `${ZONE_LABEL[hover.zone]}: ${zones[hover.zone].m}-${zones[hover.zone].a} (${fmtPct(zones[hover.zone])})`
      : null;

  return (
    <figure className="space-y-2">
      {title && <figcaption className="font-semibold">{title}</figcaption>}
      <div className="relative">
        <svg ref={svg} viewBox={`-0.5 -0.5 ${W + 1} ${H + 1}`} role="img"
          aria-label={`${title ?? "Shot chart"}: ${ZONES.map((z) => `${ZONE_LABEL[z]} ${zones[z].m} of ${zones[z].a}`).join(", ")}`}
          className={`w-full rounded-lg ${placing ? "cursor-crosshair" : ""}`} onClick={click}
          onMouseLeave={() => setHover(null)}>
          {ZONES.map((z) => {
            const b = band(zones[z]);
            return (
              <path key={z} d={REGION[z]} fill={b.fill} fillRule="evenodd"
                stroke="#0b1220" strokeWidth={0.25}
                onMouseEnter={() => setHover({ zone: z })} />
            );
          })}
          {/* Court lines */}
          <g fill="none" stroke="rgba(232,237,245,0.75)" strokeWidth={0.18} pointerEvents="none">
            <rect x={0} y={0} width={W} height={H} />
            <path d={`M${sx(-R)} 0 L${sx(-R)} ${sy(0)} A${R} ${R} 0 0 0 ${sx(R)} ${sy(0)} L${sx(R)} 0`} />
            <rect x={sx(-L)} y={0} width={L * 2} height={sy(COURT.ftLineY)} />
            <path d={`M${sx(-COURT.ftCircleR)} ${sy(COURT.ftLineY)} A${COURT.ftCircleR} ${COURT.ftCircleR} 0 0 0 ${sx(COURT.ftCircleR)} ${sy(COURT.ftLineY)}`} />
            <path d={`M${sx(-COURT.ftCircleR)} ${sy(COURT.ftLineY)} A${COURT.ftCircleR} ${COURT.ftCircleR} 0 0 1 ${sx(COURT.ftCircleR)} ${sy(COURT.ftLineY)}`} strokeDasharray="0.8 0.8" />
            <line x1={sx(-COURT.backboardHalf)} x2={sx(COURT.backboardHalf)} y1={sy(COURT.backboardY)} y2={sy(COURT.backboardY)} strokeWidth={0.3} />
            <circle cx={sx(0)} cy={sy(0)} r={COURT.rimR} stroke="#f5a524" strokeWidth={0.22} />
            <path d={`M${sx(-6)} ${H} A6 6 0 0 1 ${sx(6)} ${H}`} />
          </g>
          {/* Zone labels */}
          <g pointerEvents="none" textAnchor="middle" fontFamily="var(--font-geist-mono)">
            {ZONES.map((z) => {
              const [x, y] = LABEL_AT[z];
              const b = band(zones[z]);
              return (
                <g key={z}>
                  <text x={sx(x)} y={sy(y)} fontSize={2.3} fontWeight={700} fill={b.ink}>{zones[z].m}-{zones[z].a}</text>
                  <text x={sx(x)} y={sy(y) + 2.4} fontSize={1.7} fill={b.ink}>{fmtPct(zones[z])}</text>
                </g>
              );
            })}
          </g>
          {/* Placed made baskets */}
          {placed.map((s) => (
            <circle key={s.id} cx={sx(s.x!)} cy={sy(s.y!)} r={selected === s.id ? 1.15 : 0.85}
              fill="#f5a524" stroke="#0b1220" strokeWidth={0.3} className="cursor-pointer"
              onMouseEnter={() => setHover({ shot: s })}
              onClick={(e) => { if (!placing) { e.stopPropagation(); onSelect?.(s.id); } }} />
          ))}
        </svg>
        {tip && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-md border border-line bg-background/95 px-2 py-1 text-xs">{tip}</div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/70">
        <span>FG%</span>
        {BANDS.map((b) => (
          <span key={b.label} className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-4 rounded-sm" style={{ background: b.fill }} />{b.label}
          </span>
        ))}
        {placed.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-full border border-background bg-accent" />Made basket (placed on film)
          </span>
        )}
      </div>
      <ZoneTable zones={zones} unknown2a={unknown2a} />
    </figure>
  );
}

/** The same numbers as a table, so nothing depends on reading the colors. */
export function ZoneTable({ zones, unknown2a = 0 }: { zones: ZoneTotals; unknown2a?: number }) {
  const att = ZONES.reduce((s, z) => s + zones[z].a, 0) + unknown2a;
  const pts = (z: Zone) => zones[z].m * (z === "three" ? 3 : 2);
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-white/60">
        <tr><th className="py-1">Zone</th><th className="text-right">FG</th><th className="text-right">FG%</th>
          <th className="text-right">Share of shots</th><th className="text-right">Pts / shot</th></tr>
      </thead>
      <tbody className="font-mono">
        {ZONES.map((z) => (
          <tr key={z} className="border-t border-line">
            <td className="py-1 font-sans">{ZONE_LABEL[z]}</td>
            <td className="text-right">{zones[z].m}-{zones[z].a}</td>
            <td className="text-right">{fmtPct(zones[z])}</td>
            <td className="text-right">{att ? `${Math.round((zones[z].a / att) * 100)}%` : "–"}</td>
            <td className="text-right">{zones[z].a ? (pts(z) / zones[z].a).toFixed(2) : "–"}</td>
          </tr>
        ))}
        {unknown2a > 0 && (
          <tr className="border-t border-line text-white/60">
            <td className="py-1 font-sans">2s, zone not in file</td><td className="text-right">{unknown2a} att</td>
            <td /><td className="text-right">{Math.round((unknown2a / att) * 100)}%</td><td />
          </tr>
        )}
      </tbody>
    </table>
  );
}
