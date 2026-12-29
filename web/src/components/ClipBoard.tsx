"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtTime, parseTime } from "@/lib/season";
import { EVENT_LABEL, type ClipEvent, type Game } from "@/lib/types";
import ClipPlayer from "./ClipPlayer";

const STATUS_DOT: Record<string, string> = {
  ready: "bg-emerald-400", pending: "bg-white/30", cutting: "bg-sky-400 animate-pulse", error: "bg-red-400", no_film: "bg-white/10",
};

export default function ClipBoard({ game, events, playlists, isCoach }: {
  game: Game; events: ClipEvent[]; playlists: { id: string; name: string }[]; isCoach: boolean;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<string | null>(events[0]?.id ?? null);
  const [form, setForm] = useState({ start: "", end: "", title: "", note: "" });
  const [plId, setPlId] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const current = events.find((e) => e.id === sel) ?? null;

  async function addClip(e: React.FormEvent) {
    e.preventDefault();
    const start = parseTime(form.start), end = parseTime(form.end);
    if (start == null || end == null || end <= start) return setMsg("Enter a start and an end time, like 7:01 and 7:12.");
    const supabase = createClient();
    const { error } = await supabase.from("events").insert({
      game_id: game.id, type: "coach_cut", title: form.title || "Clip", note: form.note || null,
      t_start_s: start, t_event_s: start, t_end_s: end, source: "coach",
      clip_status: game.film_source === "mac" ? "pending" : "no_film",
    });
    if (error) return setMsg(error.message);
    if (game.film_source === "mac") await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    setForm({ start: "", end: "", title: "", note: "" });
    setMsg(null);
    router.refresh();
  }

  async function addToPlaylist() {
    if (!plId || !current) return;
    const { count } = await createClient().from("playlist_items").select("id", { count: "exact", head: true }).eq("playlist_id", plId);
    const { error } = await createClient().from("playlist_items").insert({ playlist_id: plId, event_id: current.id, position: count ?? 0 });
    setMsg(error ? error.message : "Added to playlist.");
  }

  async function remove(id: string) {
    await createClient().from("events").delete().eq("id", id);
    router.refresh();
  }

  return (
    <section className="card">
      <h2 className="mb-3 text-lg font-semibold">Coach clips <span className="muted">({events.length})</span></h2>
      <div className={events.length ? "grid gap-4 lg:grid-cols-[1fr_340px]" : "max-w-xl"}>
        {events.length > 0 && <div className="space-y-3">
          <ClipPlayer event={current} film={game} canTrim={isCoach} />
          {isCoach && current && playlists.length > 0 && (
            <div className="flex gap-2">
              <select className="input" value={plId} onChange={(e) => setPlId(e.target.value)}>
                <option value="">Add this clip to a playlist…</option>
                {playlists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn-ghost" disabled={!plId} onClick={addToPlaylist}>Add</button>
            </div>
          )}
        </div>}
        <div className="space-y-3">
          <ul className="max-h-[420px] space-y-1 overflow-auto">
            {events.map((e) => (
              <li key={e.id}>
                <button onClick={() => setSel(e.id)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${e.id === sel ? "bg-accent/20" : "hover:bg-white/5"}`}>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[e.clip_status] ?? "bg-white/20"}`} title={e.clip_status} />
                  <span className="w-12 font-mono text-xs text-white/60">{fmtTime(e.t_event_s ?? e.t_start_s)}</span>
                  <span className="truncate">{e.title ?? EVENT_LABEL[e.type] ?? e.type}</span>
                  {isCoach && e.id === sel && (
                    <span role="button" className="ml-auto text-xs text-white/50 hover:text-red-400"
                      onClick={(ev) => { ev.stopPropagation(); remove(e.id); }}>delete</span>
                  )}
                </button>
              </li>
            ))}
            {!events.length && <li className="muted">No clips yet. Import coach cuts or add one below.</li>}
          </ul>
          {isCoach && (
            <form onSubmit={addClip} className="space-y-2 border-t border-line pt-3">
              <p className="label">Add a clip (film time)</p>
              <div className="flex gap-2">
                <input className="input" placeholder="Start 7:01" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
                <input className="input" placeholder="End 7:12" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
              </div>
              <input className="input" placeholder="Title, e.g. Corner closeout" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              <textarea className="input" rows={2} placeholder="Coaching note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              <button className="btn">Add clip</button>
            </form>
          )}
          {msg && <p className="text-sm text-amber-200">{msg}</p>}
        </div>
      </div>
    </section>
  );
}
