"use client";

import { useState } from "react";
import { scorerByNumber, type Scorer } from "@/lib/scorers";

export const CHIP = "min-h-9 min-w-9 rounded-lg border px-2 text-sm tabular-nums transition lg:min-h-7 lg:min-w-8 lg:px-1.5";
export const LIT = "border-accent bg-accent font-semibold text-black";
export const HINT = "border-accent bg-accent/15 text-accent-2";
export const PLAIN = "border-line bg-white/[0.02] text-white/75 hover:border-accent/60 hover:text-white";

/** One team's jersey numbers, one tap each, and a box for a number that isn't there. Tapping the lit one clears it. */
export default function JerseyChips({ title, side, players, value, hints = [], hintFrom, what, busy, onPick }: {
  title: React.ReactNode; side: "us" | "opp"; players: Scorer[]; value?: string | null; /** Numbers to suggest while nothing is picked, and where they are from. */
  hints?: (string | undefined)[]; hintFrom: string; /** For screen readers, such as "Rebound by". */ what: string; busy: boolean; onPick: (s: Scorer | null) => void;
}) {
  const [num, setNum] = useState("");
  const list = players.filter((s) => s.side === side && s.jersey);
  for (const j of [value, ...hints]) if (j && !list.some((s) => s.jersey === j)) list.push(scorerByNumber(side, j));
  list.sort((a, b) => Number(a.jersey) - Number(b.jersey));
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 text-xs text-white/50">{title}</div>
        <form className="ml-auto flex shrink-0 gap-1" onSubmit={(ev) => {
          ev.preventDefault();
          if (!num || busy) return;
          onPick(list.find((s) => s.jersey === num) ?? scorerByNumber(side, num));
          setNum("");
        }}>
          <input className="input min-h-9 w-12 px-2 py-0 font-mono text-sm lg:min-h-6 lg:w-10 lg:px-1.5" inputMode="numeric" maxLength={2}
            aria-label={`${what} another number`} placeholder="#" value={num} onChange={(ev) => setNum(ev.target.value.replace(/\D/g, ""))} />
          {num && <button className={"rounded-lg bg-accent px-2 text-sm font-semibold text-black"} disabled={busy}>Save</button>}
        </form>
      </div>
      <div className="flex flex-wrap gap-1.5 lg:gap-1">
      {list.map((s) => {
        const on = value === s.jersey, hinted = !value && hints.includes(s.jersey!);
        return (
          <button key={s.jersey} type="button" disabled={busy} aria-pressed={on} aria-label={`${what} ${s.label}`} onClick={() => onPick(on ? null : s)}
            title={hinted ? `${s.label}, ${hintFrom}. Tap to keep it.` : s.label} className={`${CHIP} ${on ? LIT : hinted ? HINT : PLAIN}`}>{s.jersey}</button>
        );
      })}
      </div>
    </div>
  );
}
