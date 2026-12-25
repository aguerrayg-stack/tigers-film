"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { parseRoster } from "@/lib/roster";
import type { Game, OppPlayer } from "@/lib/types";

/** The other team's numbers and names, kept for the season so every game against them (or scouting them) can use it. */
export default function OpponentRoster({ game, players, isCoach }: { game: Game; players: OppPlayer[]; isCoach: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    const { players: found, bad } = parseRoster(text);
    if (!found.length) return setMsg("Type one player per line, number first, like: 4 Kai Fino");
    setBusy(true); setMsg(null);
    const supabase = createClient();
    // A number typed again replaces that player.
    const old = players.filter((p) => found.some((f) => f.jersey === p.jersey_number)).map((p) => p.id);
    const gone = old.length ? await supabase.from("players").delete().in("id", old) : { error: null };
    const { error } = gone.error ? gone : await supabase.from("players").insert(found.map((f) => ({
      team_id: game.team_id, season: game.season, jersey_number: f.jersey, name: f.name, is_opponent: true, opponent_name: game.opponent,
    })));
    setBusy(false);
    if (error) return setMsg(`Couldn't save the roster: ${error.message}`);
    setText(bad.join("\n"));
    setMsg(bad.length ? `Saved ${found.length}. Add a number to the ${bad.length === 1 ? "line" : "lines"} left in the box.` : null);
    router.refresh();
  }

  async function remove(id: string) {
    const { error } = await createClient().from("players").delete().eq("id", id);
    if (error) return setMsg(`Couldn't remove that player: ${error.message}`);
    router.refresh();
  }

  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">{game.opponent} roster <span className="muted">({players.length})</span></h2>
      {players.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {players.map((p) => (
            <li key={p.id} className="chip gap-1.5 text-sm">
              <span className="font-mono">#{p.jersey_number}</span>{p.name}
              {isCoach && <button className="text-white/40 hover:text-red-400" aria-label={`Remove #${p.jersey_number} ${p.name}`} onClick={() => remove(p.id)}>×</button>}
            </li>
          ))}
        </ul>
      ) : <p className="muted">Add their numbers and names so you can pick who scored. You can also do this later.</p>}
      {isCoach && (
        <div className="space-y-2">
          <label className="label" htmlFor="opp-roster">Add players, one per line</label>
          <textarea id="opp-roster" className="input font-mono" rows={4} placeholder={"4 Kai Fino\n12 J. Garza"} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" disabled={busy || !text.trim()} onClick={save}>Save players</button>
        </div>
      )}
      {msg && <p role="status" className="text-sm text-amber-200">{msg}</p>}
    </section>
  );
}
