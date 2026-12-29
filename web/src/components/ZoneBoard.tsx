"use client";

import { useState } from "react";
import { zonesOfShots, type LocShot } from "@/lib/shots";
import ShotChart from "./ShotChart";

/** A team's shot zones, all together or one player at a time. */
export default function ZoneBoard({ shots, makesOnly, note }: { shots: LocShot[]; /** Misses aren't known. */ makesOnly: boolean; note?: string }) {
  const [who, setWho] = useState<string | null>(null);
  const players = new Map<string, number>();
  for (const s of shots) if (s.jersey) players.set(s.jersey, (players.get(s.jersey) ?? 0) + 1);
  const mine = shots.filter((s) => !who || s.jersey === who);
  return (
    <section className="card h-full space-y-3">
      <h2 className="text-lg font-semibold">Where they {makesOnly ? "score" : "shoot"}</h2>
      {players.size > 1 && (
        <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Whose shots">
          <button type="button" aria-pressed={!who} onClick={() => setWho(null)} className={`seg py-1 ${who ? "" : "seg-on"}`}>Everyone</button>
          {[...players].sort((a, b) => b[1] - a[1]).map(([j]) => <button key={j} type="button" aria-pressed={who === j} onClick={() => setWho(j)} className={`seg py-1 ${who === j ? "seg-on" : ""}`}>#{j}</button>)}
        </div>
      )}
      <ShotChart zones={zonesOfShots(mine)} zoneShots={mine} makesOnly={makesOnly} />
      {note && <p className="text-xs text-white/55">{note}</p>}
    </section>
  );
}
