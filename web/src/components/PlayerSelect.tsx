"use client";

import Link from "next/link";
import { useRef, useState } from "react";

export type RoomPlayer = { jersey: string; name: string; points: number; twos: number; threes: number; fts: number; assists: number | null; clips: number; habits: string[]; href: string };

/** Pick a player like a game's select screen: their numbers and how they score, and one button to their clips. */
export default function PlayerSelect({ players }: { players: RoomPlayer[] }) {
  const [at, setAt] = useState(0);
  const row = useRef<HTMLUListElement>(null);
  const p = players[Math.min(at, players.length - 1)];
  function pick(i: number, focus = false) {
    const to = Math.max(0, Math.min(players.length - 1, i));
    setAt(to);
    const b = row.current?.children[to]?.querySelector("button");
    if (focus) b?.focus({ preventScroll: true });
    b?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }
  const stats: [string, number][] = [["Points", p.points], ["Twos made", p.twos], ["Threes made", p.threes], ["Free throws", p.fts], ...(p.assists == null ? [] : [["Assists", p.assists] as [string, number]])];
  return (
    <>
      <div className="room-players">
        <ul ref={row} aria-label="Players" className="room-slabs"
          onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); pick(at + d, true); } }}>
          {players.map((x, i) => (
            <li key={x.jersey} className={x === p ? "room-slab room-slab-on" : "room-slab"}>
              <button type="button" aria-pressed={x === p} onClick={() => pick(i)}>
                <span className="display room-num">{x.jersey}</span>
                <span className="room-name">{x.name || `Number ${x.jersey}`}</span>
                <span className="display room-pts">{x.points}<small>pts</small></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <section aria-live="polite" aria-label="Selected player" className="room-info">
        <h2 className="display">{p.name || `Number ${p.jersey}`}</h2>
        <dl>{stats.map(([label, n]) => <div key={label}><dt>{label}</dt><dd className="display">{n}</dd></div>)}</dl>
        <p className="room-how">How they score</p>
        <p className="flex flex-wrap gap-2">{p.habits.length ? p.habits.map((h) => <span key={h} className="bg-black px-3 py-1.5">{h}</span>) : <span className="bg-black px-3 py-1.5">No play types yet</span>}</p>
        <Link href={p.href} className="room-go display">Watch {p.clips} clip{p.clips === 1 ? "" : "s"}</Link>
      </section>
    </>
  );
}
