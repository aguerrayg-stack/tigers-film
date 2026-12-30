"use client";

import { useState } from "react";
import type { ScorePoint } from "@/lib/scoring";

type Side = "us" | "opp";
const H = 72, PAD = 8;

/**
 * Both teams' scores through the game, with a dot for each clip. Tap anywhere to jump to the nearest clip.
 * The team being watched is orange and the other is gray.
 */
export default function ScoreLine({ line, clips, current, names, lead, onPick }: {
  line: ScorePoint[]; /** Ids of the clips that can be played. */ clips: Set<string>; current: string | null;
  names: Record<Side, string>; /** The team being watched. */ lead: Side; onPick: (id: string) => void;
}) {
  const [over, setOver] = useState<ScorePoint | null>(null);
  const last = line.at(-1);
  if (!last || line.length < 2) return null;
  const top = Math.max(last.us, last.opp, 1), other: Side = lead === "us" ? "opp" : "us";
  const x = (p: ScorePoint) => p.x * 100, y = (n: number) => H - PAD - (n / top) * (H - 2 * PAD);
  const path = (s: Side) => line.reduce((d, p) => `${d} H${x(p)} V${y(p[s])}`, `M0 ${y(0)}`);
  const dots = line.filter((p) => clips.has(p.id));
  const here = dots.find((p) => p.id === current);
  const quarters = line.filter((p, i) => p.period != null && line.slice(0, i).every((q) => q.period == null || q.period < p.period!)); // a misread quarter never goes back
  const nearest = (e: React.PointerEvent | React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect(), at = (e.clientX - box.left) / box.width;
    return dots.reduce<ScorePoint | null>((a, p) => (a && Math.abs(a.x - at) <= Math.abs(p.x - at) ? a : p), null);
  };
  const side = (p: ScorePoint): Side => p.side ?? lead;

  return (
    // Back, Next and Choose clips reach the same clips from the keyboard.
    <div aria-hidden="true" className="mb-1 flex items-stretch gap-3 rounded-xl bg-black/75 px-4 pt-3 pb-1.5 [@media(max-height:480px)]:hidden">
      <div className="relative min-w-0 flex-1 cursor-pointer" style={{ height: H + 16 }}
        onPointerMove={(e) => e.pointerType === "mouse" && setOver(nearest(e))} onPointerLeave={() => setOver(null)}
        onClick={(e) => { const p = nearest(e); if (p) onPick(p.id); }}>
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="absolute inset-x-0 top-0 w-full overflow-visible" style={{ height: H }}>
          <line x1="0" x2="100" y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.25)" vectorEffect="non-scaling-stroke" />
          {quarters.slice(1).map((p) => <line key={p.id} x1={x(p)} x2={x(p)} y1="0" y2={H - PAD} stroke="rgba(255,255,255,.2)" vectorEffect="non-scaling-stroke" />)}
          {here && <line x1={x(here)} x2={x(here)} y1="0" y2={H - PAD} stroke="white" vectorEffect="non-scaling-stroke" />}
          <path d={path(other)} fill="none" stroke="#8fa3c4" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <path d={path(lead)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {dots.map((p) => {
          const on = p.id === current;
          return <span key={p.id} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ${on ? "z-10 h-3.5 w-3.5 bg-white ring-accent" : `h-2 w-2 ring-black ${side(p) === lead ? "bg-accent" : "bg-[#8fa3c4]"}`}`} style={{ left: `${x(p)}%`, top: y(p[side(p)]) }} />;
        })}
        {quarters.map((p) => <span key={p.id} className="absolute bottom-0 text-xs text-white/60" style={{ left: `${x(p)}%` }}>{p.period! > 4 ? "OT" : `Q${p.period}`}</span>)}
        {over && (
          <span className="pointer-events-none absolute -top-9 z-20 rounded-md bg-black px-2 py-1 text-xs whitespace-nowrap ring-1 ring-white/25 tabular-nums"
            style={{ left: `${x(over)}%`, transform: `translateX(-${x(over)}%)` }}>
            <b>{over[lead]}</b> {names[lead]} <b className="ml-1">{over[other]}</b> {names[other]}
          </span>
        )}
      </div>
      <ul className="flex w-24 shrink-0 flex-col justify-center gap-1 text-xs sm:w-36 sm:text-sm">
        {([lead, other] as const).map((s) => (
          <li key={s} className="flex items-center gap-2">
            <span className={`h-0.5 w-3 shrink-0 ${s === lead ? "bg-accent" : "bg-[#8fa3c4]"}`} />
            <span className="min-w-0 flex-1 truncate text-white/75">{names[s]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
