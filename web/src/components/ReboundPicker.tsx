"use client";

import JerseyChips, { CHIP, HINT, LIT, PLAIN } from "./JerseyChips";
import { reboundOf, reboundSide, tallyDiffers, type Rebound, type ReboundKind } from "@/lib/rebounds";
import type { Scorer } from "@/lib/scorers";
import type { ClipEvent } from "@/lib/types";

/** Who got the ball after a miss. The film fills in the team when it is plain; a tap changes it or adds the player. */
export default function ReboundPicker({ e, scorers, names, tally, busy, onPick }: {
  e: ClipEvent; scorers: Scorer[]; names: Record<"us" | "opp", string>; /** What the Tiger Tally has for this miss. */ tally?: Rebound;
  busy: boolean; onPick: (e: ClipEvent, r: Rebound | null) => void;
}) {
  if (!e.side) return <p className="text-xs text-white/50">Pick who shot it to mark the rebound.</p>;
  const said = e.extra?.rebound, now = reboundOf(e);
  const side = reboundSide(e, now?.kind);
  const differs = !said && tallyDiffers(now, tally);
  // Who may have got it, until the coach says: the film's read of the jersey, the Tally's player, or both
  const open = now && !now.jersey;
  const film = open && e.extra?.film_rebound === now.kind ? e.extra.film_rebounder : undefined;
  const told = open && tally?.kind === now.kind ? tally.jersey : undefined;
  const guess = film && told ? (film === told ? `The film and the Tally say #${film}.` : `The film looks like #${film}, the Tally says #${told}.`)
    : film ? `The film looks like #${film}.` : told ? `The Tally says #${told}.` : null;
  const kinds: [ReboundKind, string, string][] = [
    ["off", names[e.side], "offensive"], ["def", names[e.side === "us" ? "opp" : "us"], "defensive"], ["none", "None", ""],
  ];
  const words = (r: Rebound) => {
    const team = reboundSide(e, r.kind);
    return team ? `${r.jersey ? `${names[team]} #${r.jersey}` : names[team]}, ${r.kind === "off" ? "offensive" : "defensive"}` : "no rebound";
  };

  return (
    <div role="group" aria-label="Rebound" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 lg:gap-1">
        <span className="mr-1 text-xs text-white/50">Rebound</span>
        {kinds.map(([k, label, note]) => (
          <button key={k} type="button" disabled={busy} aria-pressed={now?.kind === k} aria-label={note ? `${label}, ${note} rebound` : "No rebound"}
            onClick={() => onPick(e, said?.kind === k ? null : { kind: k })} className={`${CHIP} ${now?.kind !== k ? PLAIN : said ? LIT : HINT}`}>
            {label}{note && <span className="opacity-70"> {note.slice(0, 3)}.</span>}
          </button>
        ))}
      </div>
      {side && now && (
        <JerseyChips title={now.label ? <span className="text-white/80">{now.label} got it</span>
          : `Who got it? ${guess ?? (said ? "" : "The team is from the film.")}`} side={side} players={scorers} value={now.jersey} hints={[film, told]} hintFrom="a suggestion" what="Rebound by" busy={busy}
          onPick={(p) => onPick(e, p ? { kind: now.kind, jersey: p.jersey!, label: p.label } : { kind: now.kind })} />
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
