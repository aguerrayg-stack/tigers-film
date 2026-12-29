"use client";

import { useEffect, useRef } from "react";
import { assistText } from "@/lib/assists";
import { fmtTime } from "@/lib/season";
import type { ClipEvent } from "@/lib/types";

/** Every basket (or missed shot) in the list in game order, by quarter. Tap one to jump to its clip. */
export default function BasketStrip({ baskets, current, tagged, onPick }: {
  baskets: ClipEvent[]; current: string | null; /** Baskets that have a play type. */ tagged: Set<string>; onPick: (id: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // Keep the basket that's showing in view, without scrolling the page.
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !on) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) el.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }, [current]);

  const quarters: { period: number | null; list: ClipEvent[] }[] = [];
  for (const e of baskets) {
    const last = quarters.at(-1);
    if (last && last.period === e.period) last.list.push(e); else quarters.push({ period: e.period, list: [e] });
  }
  if (!baskets.length) return null;
  return (
    <div ref={row} className="flex gap-1 overflow-x-auto pb-1" role="group" aria-label="Baskets in game order">
      {quarters.map((q, i) => (
        <div key={i} style={{ flex: `${q.list.length} 0 auto`, maxWidth: `${q.list.length * 4.25}rem` }}>
          <p className="mb-1 text-xs text-white/55">{q.period ? (q.period > 4 ? "OT" : `Q${q.period}`) : "?"}</p>
          <div className="flex gap-1">
            {q.list.map((e) => {
              const on = e.id === current;
              const miss = e.type === "missed_fg" || e.type === "ft_missed";
              const what = miss ? (e.type === "ft_missed" ? "FT" : "Miss") : `+${e.points}`;
              const nobody = miss ? "shooter not picked" : "scorer not picked";
              const who = e.confirmed_at ? e.extra?.scorer_label ?? "" : "";
              return (
                <button key={e.id} type="button" onClick={() => onPick(e.id)} aria-current={on || undefined}
                  aria-label={`${what === "FT" ? "Missed free throw" : what}, ${who || nobody}, ${fmtTime(e.t_event_s ?? e.t_start_s)}${assistText(e) && `, ${assistText(e)}`}${tagged.has(e.id) ? ", tagged" : ""}`}
                  title={[who || nobody, assistText(e), `film ${fmtTime(e.t_event_s ?? e.t_start_s)}`].filter(Boolean).join(" · ")}
                  className={`max-w-16 min-w-9 flex-1 rounded-md px-1 pt-1 pb-1.5 text-center leading-tight transition ${on ? "bg-accent text-black" : "bg-panel-2 hover:bg-white/10"}`}>
                  <span className={`block font-bold ${miss ? "text-xs leading-5" : "text-sm"}`}>{what}</span>
                  <span className={`block text-xs ${on ? "text-black/75" : who ? "text-white/60" : "text-amber-300"}`}>{who && e.jersey_read ? `#${e.jersey_read}` : who ? "✓" : "?"}</span>
                  <span className={`mx-auto mt-0.5 block h-0.5 w-4 rounded-full ${tagged.has(e.id) ? (on ? "bg-black/60" : "bg-accent") : "bg-transparent"}`} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
