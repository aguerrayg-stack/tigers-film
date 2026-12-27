"use client";

import { useState } from "react";
import { shotHeadline, spotsOf } from "@/lib/shotAreas";
import type { FilmShot, LocShot, ZoneTotals } from "@/lib/shots";
import ShotChart, { SpotBars } from "./ShotChart";

export type ChartSide = { label: string; zones: ZoneTotals; attempts: LocShot[]; zoneShots: LocShot[]; shots: FilmShot[]; unknown2a: number };

/** One court at a time, with the numbers beside it and whatever the page adds under them. */
export default function SeasonChart({ sides, children }: { sides: ChartSide[]; children?: React.ReactNode }) {
  const [i, setI] = useState(0);
  const s = sides[i];
  const head = shotHeadline(spotsOf(s.zones, s.zoneShots));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-2.5">
        {sides.length > 1 && (
          <div className="flex w-fit rounded-lg bg-panel p-0.5 text-sm lg:absolute" role="group" aria-label="Whose shots">
            {sides.map((x, n) => (
              <button key={x.label} type="button" aria-pressed={n === i} onClick={() => setI(n)} className={`seg py-1 ${n === i ? "seg-on" : ""}`}>{x.label}</button>
            ))}
          </div>
        )}
        <ShotChart key={i} minShots={5} zones={s.zones} unknown2a={s.unknown2a} attempts={s.attempts} zoneShots={s.zoneShots} shots={s.shots} />
      </div>
      <div className="min-w-0 space-y-4">
        <section className="rounded-2xl bg-panel p-4">
          {head && <p className="mb-3 text-lg leading-snug font-bold">{head.best}<br />{head.worst}</p>}
          <SpotBars zones={s.zones} shots={s.zoneShots} />
        </section>
        {children}
      </div>
    </div>
  );
}
