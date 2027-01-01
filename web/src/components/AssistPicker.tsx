"use client";

import { useState } from "react";
import type { Assist } from "@/lib/assists";
import { scorerByNumber, type Scorer } from "@/lib/scorers";

const CHIP = "min-h-9 min-w-9 rounded-lg border px-1.5 text-sm tabular-nums transition lg:min-h-7 lg:min-w-8";

/** Who made the pass, one tap on a jersey number. Tapping the same one again clears it. */
export default function AssistPicker({ side, players, value, tally, onPick }: {
  side: "us" | "opp"; /** The scorer's teammates. */ players: Scorer[]; value: Assist | undefined;
  /** Number the Tiger Tally gives the assist to. */ tally?: string; onPick: (a: Assist | undefined) => void;
}) {
  const [num, setNum] = useState("");
  const on = value && value !== "none" ? value.jersey : null;
  const list = [...players];
  for (const j of [on, tally]) if (j && !list.some((s) => s.jersey === j)) list.push(scorerByNumber(side, j));
  list.sort((a, b) => Number(a.jersey) - Number(b.jersey));
  const pick = (s: Scorer) => onPick(on === s.jersey ? undefined : { jersey: s.jersey!, label: s.label });
  const look = (lit: boolean, hint = false) => (lit ? "border-accent bg-accent font-semibold text-black"
    : hint ? "border-accent bg-accent/15 text-accent-2" : "border-line bg-white/[0.02] text-white/75 hover:border-accent/60 hover:text-white");

  return (
    <div role="group" aria-label="Assist" className="space-y-1.5">
      <p className="truncate text-xs text-white/50">Assist{on ? <span className="text-white/80"> {value !== "none" && value?.label}</span> : ""}</p>
      <div className="flex flex-wrap gap-1.5 lg:gap-1">
        {list.map((s) => (
          <button key={s.jersey} type="button" aria-pressed={on === s.jersey} aria-label={`Assist ${s.label}`} onClick={() => pick(s)}
            title={!value && tally === s.jersey ? `${s.label}, from the Tiger Tally. Tap to keep it.` : s.label}
            className={`${CHIP} ${look(on === s.jersey, !value && tally === s.jersey)}`}>{s.jersey}</button>
        ))}
        <button type="button" aria-pressed={value === "none"} aria-label="No assist" onClick={() => onPick(value === "none" ? undefined : "none")}
          className={`${CHIP} ${look(value === "none")}`}>None</button>
        <input className="input min-h-9 w-14 px-2 py-0 font-mono text-sm lg:min-h-7 lg:w-12 lg:px-1.5" inputMode="numeric" maxLength={2} aria-label="Type the passer's jersey number, then Enter" placeholder="or #"
          value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !num) return;
            const s = list.find((x) => x.jersey === num) ?? scorerByNumber(side, num);
            onPick({ jersey: num, label: s.label }); setNum(""); e.currentTarget.blur();
          }} />
      </div>
    </div>
  );
}
