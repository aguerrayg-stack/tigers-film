"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtTime } from "@/lib/season";
import type { EngineFile, Game } from "@/lib/types";

const STATUS: Record<Game["film_status"], string> = {
  none: "No film linked yet.",
  waiting: "Waiting for your Mac to start.",
  processing: "Your Mac is working on the film.",
  ready: "Clips are ready.",
  error: "Something went wrong on the Mac.",
};

function youtubeId(url: string) {
  const m = /(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(url);
  return m?.[1] ?? null;
}

export default function FilmPanel({ game, files, beats, isCoach }: {
  game: Game; files: EngineFile[]; beats: { host: string; seen_at: string; version: string | null }[]; isCoach: boolean;
}) {
  const router = useRouter();
  const [fileId, setFileId] = useState(game.film_file_id ?? "");
  const [yt, setYt] = useState(game.film_source === "youtube" ? game.film_url ?? "" : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // While the Mac is working, refresh the page every 10 s so new clips and status show up.
  const working = game.film_status === "waiting" || game.film_status === "processing";
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [working, router]);
  const linked = files.find((f) => f.id === game.film_file_id);
  // Read the clock after the page loads, not while it is being rendered.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [beats]);
  const online = now == null ? [] : beats.filter((b) => now - new Date(b.seen_at).getTime() < 3 * 60_000);

  async function linkMacFile() {
    if (!fileId) return;
    setBusy(true); setErr(null);
    const supabase = createClient();
    const f = files.find((x) => x.id === fileId);
    const { error } = await supabase.from("games").update({
      film_source: "mac", film_file_id: fileId, film_url: null, film_status: "waiting",
      film_duration_s: f?.duration_s ?? null, film_message: null,
    }).eq("id", game.id);
    if (!error) {
      // Read the scoreboard for made baskets, then cut every clip.
      const { error: jobErr } = await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "find_makes" });
      if (jobErr) setErr(jobErr.message);
    } else setErr(error.message);
    setBusy(false);
    router.refresh();
  }

  async function linkYoutube() {
    if (!youtubeId(yt)) return setErr("That doesn't look like a YouTube link.");
    setBusy(true); setErr(null);
    const { error } = await createClient().from("games").update({
      film_source: "youtube", film_url: yt, film_file_id: null, film_status: "ready", film_message: null,
    }).eq("id", game.id);
    if (error) setErr(error.message);
    setBusy(false);
    router.refresh();
  }

  async function recut() {
    setBusy(true);
    const supabase = createClient();
    await supabase.from("games").update({ film_status: "waiting" }).eq("id", game.id);
    await supabase.from("engine_jobs").insert({ team_id: game.team_id, game_id: game.id, kind: "cut_clips" });
    setBusy(false);
    router.refresh();
  }

  return (
    <section className="card space-y-3">
      <div className="flex items-center">
        <h2 className="text-lg font-semibold">Film</h2>
        <span className={`ml-auto text-xs ${online.length ? "text-emerald-400" : "text-white/50"}`}>
          {online.length ? `● ${online.map((b) => b.host).join(", ")} online` : "○ Mac engine offline"}
        </span>
      </div>
      <p className="text-sm">{STATUS[game.film_status]} {game.film_message && <span className="text-amber-300">{game.film_message}</span>}</p>
      {linked && (
        <p className="muted">On {linked.host}: <span className="font-mono">{linked.file_name}</span> · {fmtTime(linked.duration_s)}</p>
      )}
      {game.film_source === "youtube" && game.film_url && <p className="muted">YouTube: {game.film_url}</p>}

      {isCoach && (
        <div className="space-y-3 border-t border-line pt-3">
          <div>
            <label className="label">Film on your Mac</label>
            {files.length ? (
              <div className="flex gap-2">
                <select className="input" value={fileId} onChange={(e) => setFileId(e.target.value)}>
                  <option value="">Choose a file from the film inbox on your Mac…</option>
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.file_name} · {fmtTime(f.duration_s)}{f.height ? ` · ${f.height}p` : ""} · {f.host}
                    </option>
                  ))}
                </select>
                <button className="btn" disabled={!fileId || busy} onClick={linkMacFile}>Use</button>
              </div>
            ) : (
              <p className="muted">Drop the game film into the <span className="font-mono">Tigers Film/Inbox</span> folder on your Mac. It shows up here in a minute.</p>
            )}
          </div>
          <div>
            <label className="label">Or a YouTube link (full-game playback, no clip cutting)</label>
            <div className="flex gap-2">
              <input className="input" placeholder="https://youtu.be/…" value={yt} onChange={(e) => setYt(e.target.value)} />
              <button className="btn-ghost" disabled={!yt || busy} onClick={linkYoutube}>Link</button>
            </div>
          </div>
          {game.film_source === "mac" && (
            <button className="btn-ghost" disabled={busy} onClick={recut}>Re-cut clips</button>
          )}
          {err && <p className="text-sm text-red-400">{err}</p>}
        </div>
      )}
    </section>
  );
}
