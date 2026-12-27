"use client";

import { useRef, useState } from "react";

type Pt = [number, number];
type Tool = "circle" | "arrow" | "pen";
export type Mark = { tool: Tool; color: string; pts: Pt[] };

const TOOLS: [Tool, string][] = [["circle", "Circle"], ["arrow", "Arrow"], ["pen", "Pen"]];
const COLORS: [string, string][] = [["#ff8a1f", "Orange"], ["#ffffff", "White"], ["#38bdf8", "Blue"]];

/**
 * Drawing on a paused frame. The picture is measured in the film's own pixels and fitted the same
 * way the video is, so marks land where the coach draws them on any screen.
 */
export default function Draw({ size, marks, onChange, onDone, onPlay }: {
  size: { w: number; h: number }; marks: Mark[]; onChange: (m: Mark[]) => void; onDone: () => void; onPlay: () => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<Tool>("circle");
  const [color, setColor] = useState(COLORS[0][0]);
  const [live, setLive] = useState<Mark | null>(null);
  const wide = size.w / 220;

  function at(e: React.PointerEvent): Pt | null {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }
  function down(e: React.PointerEvent<SVGSVGElement>) {
    const p = at(e);
    if (!p || live || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setLive({ tool, color, pts: [p, p] });
  }
  function move(e: React.PointerEvent) {
    const p = at(e);
    if (!live || !p) return;
    setLive({ ...live, pts: live.tool === "pen" ? [...live.pts, p] : [live.pts[0], p] });
  }
  function up() {
    if (!live) return;
    const xs = live.pts.map((p) => p[0]), ys = live.pts.map((p) => p[1]);
    // A tap that never moved isn't a mark.
    if (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) > size.w / 100) onChange([...marks, live]);
    setLive(null);
  }

  const btn = "grid h-11 min-w-11 place-items-center rounded-xl px-3 text-sm font-semibold transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-30";
  return (
    <div data-controls>
      <svg ref={svg} viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Drawing, ${marks.length} marks`}
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setLive(null)}>
        {[...marks, ...(live ? [live] : [])].map((m, i) => (
          <g key={i} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <Shape m={m} color="rgba(7,11,20,0.7)" width={wide * 1.9} head={wide} />
            <Shape m={m} color={m.color} width={wide} head={wide} />
          </g>
        ))}
      </svg>
      <div className="absolute inset-x-0 bottom-3 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-1 rounded-2xl bg-black/80 p-1.5 sm:bottom-5" role="toolbar" aria-label="Drawing">
        {TOOLS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tool === k} onClick={() => setTool(k)} className={`${btn} ${tool === k ? "bg-white/20" : ""}`}>{label}</button>
        ))}
        {COLORS.map(([c, name]) => (
          <button key={c} type="button" aria-label={name} aria-pressed={color === c} onClick={() => setColor(c)} className="grid h-11 w-10 place-items-center rounded-xl hover:bg-white/15">
            <span className={`h-6 w-6 rounded-full ${color === c ? "ring-2 ring-white ring-offset-2 ring-offset-black" : ""}`} style={{ background: c }} />
          </button>
        ))}
        <button type="button" className={btn} disabled={!marks.length} onClick={() => onChange(marks.slice(0, -1))}>Undo</button>
        <button type="button" className={btn} disabled={!marks.length} onClick={() => onChange([])}>Clear</button>
        <button type="button" className={btn} onClick={onDone}>Done</button>
        <button type="button" className={`${btn} bg-accent text-black hover:bg-accent`} onClick={onPlay}>Play</button>
      </div>
    </div>
  );
}

function Shape({ m, color, width, head }: { m: Mark; color: string; width: number; head: number }) {
  const [a] = m.pts, b = m.pts[m.pts.length - 1];
  const line = { stroke: color, strokeWidth: width };
  if (m.tool === "circle") {
    return <ellipse cx={(a[0] + b[0]) / 2} cy={(a[1] + b[1]) / 2} rx={Math.abs(b[0] - a[0]) / 2} ry={Math.abs(b[1] - a[1]) / 2} {...line} />;
  }
  if (m.tool === "pen") return <polyline points={m.pts.map((p) => p.join(",")).join(" ")} {...line} />;
  const turn = Math.atan2(b[1] - a[1], b[0] - a[0]), wing = (d: number) => `${b[0] - Math.cos(turn + d) * head * 5},${b[1] - Math.sin(turn + d) * head * 5}`;
  return <><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...line} /><polyline points={`${wing(0.5)} ${b.join(",")} ${wing(-0.5)}`} {...line} /></>;
}
