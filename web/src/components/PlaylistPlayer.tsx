"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import type { ClipEvent } from "@/lib/types";
import ClipPlayer from "./ClipPlayer";

type Item = { id: string; note: string | null; events: ClipEvent & { games: { opponent: string; game_date: string; film_source: string | null; film_url: string | null } } };

export default function PlaylistPlayer({ items, isCoach }: { items: Item[]; isCoach: boolean }) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const cur = items[i];
  if (!items.length) return <p className="card muted">This playlist is empty. Add clips from a game page.</p>;

  async function removeItem(id: string) {
    await createClient().from("playlist_items").delete().eq("id", id);
    setI(0);
    router.refresh();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="card space-y-3">
        <ClipPlayer event={cur.events} film={cur.events.games} autoPlay={auto}
          onEnded={() => auto && i < items.length - 1 && setI(i + 1)} />
        <div className="flex items-center gap-2">
          <button className="btn-ghost" disabled={i === 0} onClick={() => setI(i - 1)}>◀ Prev</button>
          <button className="btn-ghost" disabled={i === items.length - 1} onClick={() => setI(i + 1)}>Next ▶</button>
          <span className="muted">{i + 1} of {items.length}</span>
          <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-advance</label>
        </div>
        {cur.note && <p className="text-sm text-accent">{cur.note}</p>}
      </div>
      <ol className="card max-h-[560px] space-y-1 overflow-auto">
        {items.map((it, n) => (
          <li key={it.id}>
            <button onClick={() => setI(n)} className={`flex w-full gap-2 rounded px-2 py-1.5 text-left text-sm ${n === i ? "bg-accent/20" : "hover:bg-white/5"}`}>
              <span className="w-5 text-white/50">{n + 1}</span>
              <span className="flex-1 truncate">{it.events.title}<span className="block text-xs text-white/50">vs {it.events.games.opponent} · {fmtTime(it.events.t_event_s ?? it.events.t_start_s)}</span></span>
              {isCoach && n === i && <span role="button" className="text-xs text-white/50 hover:text-red-400" onClick={(e) => { e.stopPropagation(); removeItem(it.id); }}>remove</span>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
