"use client";

import { useEffect, useRef, useState } from "react";
import { assistsOf, byQuarter, flowOf, KINDS, mixOf, quarterName, standouts, topScorers, type Kind, type Score, type Scorer, type Side } from "@/lib/gameStats";

/** Team colors on every chart: orange for the first team named, blue for the other. */
const TEAM = { lead: "#e0761a", other: "#3987e5" };

type Names = Record<Side, string>;

/** A game or a team's games in pictures: the score as it went, where points come from, who scores and who passes. */
export default function GameVisuals({ scores, names, lead, flow = true, both = true, court }: {
  scores: Score[]; names: Names; /** The team it's about: ours in our games, the scouted one on scouting film. */ lead: Side;
  /** One game's running score. */ flow?: boolean; /** Show the other team's points and players too. */ both?: boolean;
  /** Shot zones, shown first. */ court?: React.ReactNode;
}) {
  const other: Side = lead === "us" ? "opp" : "us";
  const of = (s: Side) => scores.filter((x) => x.side === s);
  const sides = (both ? [lead, other] : [lead]).filter((s) => of(s).length);
  const [who, setWho] = useState<Side>(lead);
  const [on, setOn] = useState(sides[0] ?? lead);
  const facts = standouts(scores, lead);
  if (!scores.length) return null;
  const shown = sides.includes(who) ? who : sides[0], ass = assistsOf(of(sides.includes(on) ? on : sides[0]));
  const pick = (value: Side, set: (s: Side) => void, label: string) => sides.length > 1 && (
    <div className="ml-auto flex rounded-lg bg-white/5 p-0.5 text-sm" role="group" aria-label={label}>
      {sides.map((s) => <button key={s} type="button" aria-pressed={value === s} onClick={() => set(s)} className={`seg py-1 ${value === s ? "seg-on" : ""}`}>{names[s]}</button>)}
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {court && <div className="min-w-0 lg:row-span-2">{court}</div>}
      {facts.length > 0 && (
        <section className={`card space-y-2 ${court ? "" : "lg:col-span-2"}`}>
          <h2 className="text-lg font-semibold">What stands out for {names[lead]}</h2>
          <ul className={`grid gap-x-8 gap-y-1.5 text-[15px] ${court ? "" : "md:grid-cols-2"}`}>{facts.map((f) => <li key={f} className="flex gap-2.5"><span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{f}</li>)}</ul>
        </section>
      )}
      {flow && of(other).length > 0 && of(lead).length > 0 && (
        <section className="card space-y-3 lg:col-span-2">
          <h2 className="text-lg font-semibold">How the score went</h2>
          <Flow scores={scores} names={names} lead={lead} other={other} />
        </section>
      )}
      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Where the points come from</h2>
        {sides.map((s) => <MixBar key={s} name={sides.length > 1 ? names[s] : null} scores={of(s)} />)}
        <Legend />
      </section>
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">Who scores</h2>{pick(shown, setWho, "Whose scorers")}</div>
        <Scorers list={topScorers(of(shown))} />
        <Legend />
      </section>
      {!flow && <section className="card space-y-3"><h2 className="text-lg font-semibold">Points by quarter</h2><Quarters scores={scores} names={names} lead={lead} other={other} /></section>}
      {sides.some((s) => assistsOf(of(s)).seen > 0) && (
        <section className={`card space-y-3 ${flow || court ? "lg:col-span-2" : ""}`}>
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">Who passes to whom</h2>{pick(sides.includes(on) ? on : sides[0], setOn, "Whose assists")}</div>
          {ass.seen ? <Passing a={ass} wide={flow || !!court} /> : <p className="muted">No assists yet. Add them on the Film tab.</p>}
        </section>
      )}
    </div>
  );
}

function Legend() {
  return <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/65">{KINDS.map((k) => <span key={k.key} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: k.color }} />{k.label}</span>)}</p>;
}

/** One team's points split into twos, threes and free throws. */
function MixBar({ name, scores }: { name: string | null; scores: Score[] }) {
  const m = mixOf(scores), parts = KINDS.filter((k) => m[k.key]);
  return (
    <div className="space-y-1.5">
      {name && <p className="flex text-sm"><span className="flex-1">{name}</span><b className="tabular-nums">{m.total}</b></p>}
      <div className="flex h-7 gap-0.5">
        {parts.map((k) => {
          const share = m[k.key] / m.total;
          return (
            <span key={k.key} title={`${k.label}: ${m[k.key]} points, ${Math.round(share * 100)}%`} className="flex items-center overflow-hidden rounded px-2 text-sm font-semibold text-white" style={{ width: `${share * 100}%`, background: k.color }}>
              {share > 0.12 && `${Math.round(share * 100)}%`}
            </span>
          );
        })}
      </div>
      <p className="text-[13px] text-white/60 tabular-nums">{parts.map((k) => `${m[k.key]} from ${k.label.toLowerCase()}`).join(", ")}</p>
    </div>
  );
}

const split = (p: Scorer) => KINDS.filter((k) => p.mix[k.key]).map((k) => {
  const n = p.mix[k.key] / ({ two: 2, three: 3, ft: 1 } as Record<Kind, number>)[k.key];
  return `${n} ${n === 1 ? k.one : k.label.toLowerCase()}`;
}).join(", ");

function Scorers({ list }: { list: Scorer[] }) {
  const [all, setAll] = useState(false);
  const max = Math.max(...list.map((p) => p.mix.total)), shown = all ? list : list.slice(0, 8);
  return (
    <>
      <ul className="space-y-2">
        {shown.map((p) => (
          <li key={p.key} title={`${p.label}: ${split(p)}`} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
            <span className={`truncate ${p.key ? "" : "text-white/55"}`}>{p.label}</span>
            <span className="flex h-4 gap-0.5" style={{ width: `${(p.mix.total / max) * 100}%` }}>
              {KINDS.filter((k) => p.mix[k.key]).map((k) => <span key={k.key} className="last:rounded-r" style={{ width: `${(p.mix[k.key] / p.mix.total) * 100}%`, background: k.color }} />)}
            </span>
            <b className="text-right tabular-nums">{p.mix.total}<span className="sr-only"> points: {split(p)}</span></b>
          </li>
        ))}
      </ul>
      {list.length > 8 && <button type="button" className="text-sm text-white/60 hover:text-white" onClick={() => setAll(!all)}>{all ? "Show fewer" : `${list.length - 8} more`}</button>}
    </>
  );
}

function Passing({ a, wide }: { a: ReturnType<typeof assistsOf>; wide: boolean }) {
  const max = a.pairs[0]?.n ?? 1;
  return (
    <>
      <p className="text-sm text-white/70">{a.helped} of {a.seen} made field goals came off a pass{a.seen < a.fgs && `. ${a.fgs - a.seen} more haven't been checked for an assist`}.</p>
      {a.pairs.length > 0 && (
        <ul className={`grid gap-x-10 gap-y-2 ${wide ? "md:grid-cols-2" : ""}`}>
          {a.pairs.slice(0, 8).map((p) => (
            <li key={`${p.from}>${p.to}`} className="grid grid-cols-[minmax(0,1fr)_6rem_1.25rem] items-center gap-3 text-sm">
              <span className="truncate">{p.from} <span className="text-white/50">to</span> {p.to}</span>
              <span className="h-2.5 rounded-r bg-accent" style={{ width: `${(p.n / max) * 100}%` }} />
              <b className="text-right tabular-nums">{p.n}</b>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Quarters({ scores, names, lead, other }: { scores: Score[]; names: Names; lead: Side; other: Side }) {
  const q = byQuarter(scores), max = Math.max(1, ...q.flatMap((x) => [x.us, x.opp]));
  const pair = [[lead, names[lead], TEAM.lead], [other, names[other], TEAM.other]] as const;
  return (
    <>
      <div className="flex h-40 items-end gap-4 border-b border-line">
        {q.map((x) => (
          <div key={x.period} className="flex h-full flex-1 items-end justify-center gap-0.5">
            {pair.map(([s, name, color]) => (
              <span key={s} title={`${name}, ${quarterName(x.period)}: ${x[s]}`} className="flex h-full w-6 flex-col items-center justify-end gap-1">
                <span className="text-xs tabular-nums">{x[s]}</span><span className="w-full rounded-t" style={{ height: `${(x[s] / max) * 82}%`, background: color }} />
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="flex gap-4 text-center text-xs text-white/60">{q.map((x) => <span key={x.period} className="flex-1">{quarterName(x.period)}</span>)}</div>
      <Teams pair={pair} />
    </>
  );
}

const Teams = ({ pair }: { pair: readonly (readonly [Side, string, string])[] }) => (
  <p className="flex flex-wrap gap-x-4 text-xs text-white/65">{pair.map(([s, name, color]) => <span key={s} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{name}</span>)}</p>
);

const VH = 250, PAD = { l: 34, r: 14, t: 12, b: 24 };

/** Both teams' running score, with the points in each quarter under it. */
function Flow({ scores, names, lead, other }: { scores: Score[]; names: Names; lead: Side; other: Side }) {
  const pts = flowOf(scores), q = byQuarter(scores);
  const [at, setAt] = useState<number | null>(null);
  // Drawn at its real width, so the numbers stay readable on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [VW, setVW] = useState(1000);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => { if (el.clientWidth) setVW(el.clientWidth); });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const end = q.length, last = pts.at(-1)!, top = Math.ceil(Math.max(last.us, last.opp, 10) / 10) * 10, step = top > 60 ? 20 : 10;
  const X = (x: number) => PAD.l + (x / end) * (VW - PAD.l - PAD.r), Y = (v: number) => VH - PAD.b - (v / top) * (VH - PAD.t - PAD.b);
  const path = (s: Side) => pts.map((p, i) => (i ? `H${X(p.x).toFixed(1)}V${Y(p[s]).toFixed(1)}` : `M${X(p.x)} ${Y(0)}`)).join("") + `H${X(end)}`;
  const pair = [[lead, names[lead], TEAM.lead], [other, names[other], TEAM.other]] as const;
  const p = at != null ? pts[at] : null;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (((e.clientX - r.left) / r.width) * VW - PAD.l) / (VW - PAD.l - PAD.r) * end;
    setAt(Math.max(0, pts.findLastIndex((z) => z.x <= Math.max(0, x))));
  };
  return (
    <>
      <div ref={box} className="relative">
        <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full touch-pan-y" role="img" aria-label={`Running score. Final: ${names[lead]} ${last[lead]}, ${names[other]} ${last[other]}.`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
          {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}><line x1={PAD.l} x2={VW - PAD.r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={PAD.l - 8} y={Y(v) + 4} textAnchor="end" fontSize={12} fill="rgba(255,255,255,0.55)">{v}</text></g>
          ))}
          {q.map((x, i) => (
            <g key={x.period}>{i > 0 && <line x1={X(i)} x2={X(i)} y1={PAD.t} y2={VH - PAD.b} stroke="var(--line)" />}
              <text x={X(i + 0.5)} y={VH - 6} textAnchor="middle" fontSize={12} fill="rgba(255,255,255,0.55)">{quarterName(x.period)}</text></g>
          ))}
          {[...pair].reverse().map(([s, , color]) => <path key={s} d={path(s)} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />)}
          {p && <line x1={X(p.x)} x2={X(p.x)} y1={PAD.t} y2={VH - PAD.b} stroke="rgba(255,255,255,0.4)" />}
          {p && pair.map(([s, , color]) => <circle key={s} cx={X(p.x)} cy={Y(p[s])} r={5} fill={color} stroke="var(--panel)" strokeWidth={2} />)}
        </svg>
        {p && (
          <div className="pointer-events-none absolute top-2 rounded-md bg-background/95 px-2.5 py-1.5 text-xs whitespace-nowrap" style={p.x > end / 2 ? { right: `${100 - (X(p.x) / VW) * 100 + 1}%` } : { left: `${(X(p.x) / VW) * 100 + 1}%` }}>
            <b className="text-sm tabular-nums">{names[lead]} {p[lead]}, {names[other]} {p[other]}</b>
            {p.by && <span className="block text-white/65">{quarterName(p.by.period)}: {p.by.label ?? names[p.by.side]} +{p.by.points}</span>}
          </div>
        )}
      </div>
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-white/60"><tr><th className="text-left font-normal">Points by quarter</th>{q.map((x) => <th key={x.period} className="px-2 text-right font-normal">{quarterName(x.period)}</th>)}<th className="pl-2 text-right font-normal">Total</th></tr></thead>
        <tbody>
          {pair.map(([s, name, color]) => (
            <tr key={s} className="border-t border-line"><td className="py-1.5"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{name}</td>
              {q.map((x) => <td key={x.period} className={`px-2 text-right ${x[s] > x[s === "us" ? "opp" : "us"] ? "font-bold" : "text-white/70"}`}>{x[s]}</td>)}<td className="pl-2 text-right font-bold">{last[s]}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
