"use client";

import { DEFENSE, fitsTags, groupOf, tagGroups } from "@/lib/tagGroups";

const CHIP = "rounded-lg border px-2.5 py-1.5 text-sm transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";
const ON = "border-accent bg-accent font-semibold text-black", OFF = "border-line hover:border-accent/60";

/**
 * Pick play types to watch, with similar tags merged: one tap takes the whole group, then its tags
 * open up to leave some out. Several groups add up. A defense narrows what's picked to that look.
 */
export default function TagPicker({ all, left, picked, onPick }: {
  /** Tags of every clip. */ all: string[][]; /** Tags of the clips the other filters leave, for the counts. */ left: string[][];
  picked: string[]; onPick: (picked: string[]) => void;
}) {
  // Play types count the clips against the picked defense, and defenses count the picked play types.
  const isDef = (t: string) => groupOf(t) === DEFENSE;
  const count = (narrow: string[], defense: boolean) => tagGroups(left.filter((t) => fitsTags(t, narrow))).filter((g) => (g.name === DEFENSE) === defense);
  const now = new Map([...count(picked.filter(isDef), false), ...count(picked.filter((t) => !isDef(t)), true)].map((g) => [g.name, g]));
  const groups = tagGroups(all);
  const how = groups.filter((g) => g.name !== DEFENSE), def = groups.find((g) => g.name === DEFENSE);
  const flip = (t: string) => onPick(picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]);
  const n = (group: string, tag: string) => now.get(group)?.tags.find(([t]) => t === tag)?.[1] ?? 0;
  if (!groups.length) return <p className="text-sm text-white/60">None of these clips have tags yet.</p>;
  const open = how.filter((g) => g.tags.length > 1 && g.tags.some(([t]) => picked.includes(t)));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Play types">
        <button type="button" aria-pressed={!picked.length} onClick={() => onPick([])} className={`${CHIP} ${picked.length ? OFF : ON}`}>All</button>
        {how.map((g) => {
          const some = g.tags.some(([t]) => picked.includes(t)), names = g.tags.map(([t]) => t);
          return (
            <button key={g.name} type="button" aria-pressed={some} className={`${CHIP} ${some ? ON : OFF}`}
              onClick={() => onPick(some ? picked.filter((t) => !names.includes(t)) : [...picked, ...names])}>
              {g.tags.length === 1 ? names[0] : g.name} <span className="opacity-70">{now.get(g.name)?.n ?? 0}</span>
            </button>
          );
        })}
      </div>
      {open.map((g) => (
        <div key={g.name} role="group" aria-label={`Tags in ${g.name}`}>
          <p className="mb-1 text-[13px] text-white/60">{g.name}: tap one to leave it out</p>
          <div className="flex flex-wrap gap-1">
            {g.tags.map(([t]) => {
              const on = picked.includes(t);
              return <button key={t} type="button" aria-pressed={on} onClick={() => flip(t)} className={`rounded-md border px-2 py-1 text-[13px] ${on ? "border-accent/70 text-accent" : "border-line text-white/50 line-through"}`}>{t} {n(g.name, t)}</button>;
            })}
          </div>
        </div>
      ))}
      {def && (
        <div role="group" aria-label="Defense they faced">
          <p className="mb-1 text-[13px] text-white/60">Only against</p>
          <div className="flex flex-wrap gap-1.5">
            {def.tags.map(([t]) => <button key={t} type="button" aria-pressed={picked.includes(t)} onClick={() => flip(t)} className={`${CHIP} ${picked.includes(t) ? ON : OFF}`}>{t.replace(/^vs /i, "")} <span className="opacity-70">{n(DEFENSE, t)}</span></button>)}
          </div>
        </div>
      )}
    </div>
  );
}
