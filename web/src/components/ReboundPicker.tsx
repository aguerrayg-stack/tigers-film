"use client";

import { useState } from "react";
import { reboundOf, reboundSide, tallyDiffers, type Rebound, type ReboundKind } from "@/lib/rebounds";
import { scorerByNumber, type Scorer } from "@/lib/scorers";
import type { ClipEvent } from "@/lib/types";

const CHIP = "min-h-9 min-w-9 rounded-lg border px-2 text-sm tabular-nums transition lg:min-h-7 lg:min-w-8 lg:px-1.5";
const LIT = "border-accent bg-accent font-semibold text-black";
const HINT = "border-accent bg-accent/15 text-accent-2";
const PLAIN = "border-line bg-white/[0.02] text-white/75 hover:border-accent/60 hover:text-white";

/** Who got the ball after a miss. The film fills in the team when it is plain; a tap changes it or adds the player. */
export default function ReboundPicker({ e, scorers, names, tally, busy, onPick }: {
  e: ClipEvent; scorers: Scorer[]; names: Record<"us" | "opp", string>; /** What the Tiger Tally has for this miss. */ tally?: Rebound;
  busy: boolean; onPick: (e: ClipEvent, r: Rebound | null) => void;
}) {
  const [num, setNum] = useState("");
  if (!e.side) return <p className="text-xs text-white/50">Pick who shot it to mark the rebound.</p>;
  const said = e.extra?.rebound, now = reboundOf(e);
  const side = reboundSide(e, now?.kind);
  const differs = !said && tallyDiffers(now, tally);
  const hint = now && !now.jersey && tally?.kind === now.kind ? tally.jersey : undefined;
  const kinds: [ReboundKind, string, string][] = [
    ["off", names[e.side], "offensive"], ["def", names[e.side === "us" ? "opp" : "us"], "defensive"], ["none", "None", ""],
  ];
  const players = side ? scorers.filter((s) => s.side === side && s.jersey) : [];
  if (side) for (const j of [now?.jersey, hint]) if (j && !players.some((s) => s.jersey === j)) players.push(scorerByNumber(side, j));
  players.sort((a, b) => Number(a.jersey) - Number(b.jersey));
  const setPlayer = (s: Scorer) => now && onPick(e, now.jersey === s.jersey ? { kind: now.kind } : { kind: now.kind, jersey: s.jersey!, label: s.label });
  const words = (r: Rebound) => {
    const team = reboundSide(e, r.kind);
    return team ? `${r.jersey ? `${names[team]} #${r.jersey}` : names[team]}, ${r.kind === "off" ? "offensive" : "defensive"}` : "no rebound";
  };

  return (
    <div role="group" aria-label="Rebound" className="space-y-1.5">
      <p className="truncate text-xs text-white/50">
        Rebound{now?.label ? <span className="text-white/80"> {now.label}</span> : ""}{!said && now ? " · team from the film" : ""}{hint ? ` · #${hint} from the Tally, tap to keep` : ""}
      </p>
      <div className="flex flex-wrap gap-1.5 lg:gap-1">
        {kinds.map(([k, label, note]) => (
          <button key={k} type="button" disabled={busy} aria-pressed={now?.kind === k} aria-label={note ? `${label}, ${note} rebound` : "No rebound"}
            onClick={() => onPick(e, said?.kind === k ? null : { kind: k })} className={`${CHIP} ${now?.kind !== k ? PLAIN : said ? LIT : HINT}`}>
            {label}{note && <span className="opacity-70"> {note.slice(0, 3)}.</span>}
          </button>
        ))}
      </div>
      {side && (
        <div className="flex flex-wrap gap-1.5 lg:gap-1">
          {players.map((s) => (
            <button key={s.jersey} type="button" disabled={busy} aria-pressed={now?.jersey === s.jersey} aria-label={`Rebound by ${s.label}`} onClick={() => setPlayer(s)}
              title={hint === s.jersey ? `${s.label}, from the Tiger Tally. Tap to keep it.` : s.label}
              className={`${CHIP} ${now?.jersey === s.jersey ? LIT : hint === s.jersey ? HINT : PLAIN}`}>{s.jersey}</button>
          ))}
          <input className="input min-h-9 w-14 px-2 py-0 font-mono text-sm lg:min-h-7 lg:w-12 lg:px-1.5" inputMode="numeric" maxLength={2}
            aria-label="Type the rebounder's jersey number, then Enter" placeholder="or #" value={num} onChange={(ev) => setNum(ev.target.value.replace(/\D/g, ""))}
            onKeyDown={(ev) => {
              if (ev.key !== "Enter" || !num || busy) return;
              const s = players.find((x) => x.jersey === num) ?? scorerByNumber(side, num);
              if (now) onPick(e, { kind: now.kind, jersey: num, label: s.label });
              setNum("");
            }} />
        </div>
      )}
      {differs && tally && (
        <div className="space-y-1.5 rounded-lg border border-amber-300/30 bg-amber-300/5 p-2 text-xs">
          <p className="text-amber-200">{now ? `The film says ${words(now)}. The Tally says ${words(tally)}.` : `The film isn't clear. The Tally says ${words(tally)}.`} Check the clip.</p>
          <div className="flex flex-wrap gap-1.5">
            {now && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onPick(e, now)}>Film is right</button>}
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => onPick(e, tally)}>{now ? "Tally is right" : "Use the Tally"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
