"""The engine loop: report in, scan the inbox, run queued jobs.

Full game film never leaves the Mac. Only clips (under 50 MB each) and small
thumbnails go to Supabase Storage.
"""
from __future__ import annotations

import logging
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from supabase import Client, create_client

from . import __version__
from .config import Config
from .scoreboard import LAYOUTS, Layout, clip_window, confidence, read_film
from .video import VIDEO_EXT, cut_clip, probe, thumbnail

log = logging.getLogger("tigers_engine")
TODO_CLIP = ("pending", "no_film", "error", "cutting")


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Engine:
    def __init__(self, cfg: Config, db: Client | None = None):
        self.cfg = cfg
        self.db = db or create_client(cfg.supabase_url, cfg.secret_key)
        cfg.inbox.mkdir(parents=True, exist_ok=True)
        cfg.work.mkdir(parents=True, exist_ok=True)

    # ---------- heartbeat ----------

    def heartbeat(self) -> None:
        self.db.table("engine_heartbeats").upsert(
            {"team_id": self.cfg.team_id, "host": self.cfg.host, "version": __version__, "seen_at": now()}
        ).execute()

    # ---------- inbox ----------

    def scan_inbox(self) -> int:
        """Register new films in the inbox and mark ones that were removed."""
        known = {
            r["local_path"]: r
            for r in self.db.table("engine_files").select("id, local_path, size_bytes, missing")
            .eq("team_id", self.cfg.team_id).eq("host", self.cfg.host).execute().data
        }
        seen: set[str] = set()
        added = 0
        for path in sorted(self.cfg.inbox.rglob("*")):
            if not path.is_file() or path.suffix.lower() not in VIDEO_EXT or path.name.startswith("."):
                continue
            key = str(path)
            seen.add(key)
            size = path.stat().st_size
            row = known.get(key)
            if row and row["size_bytes"] == size and not row["missing"]:
                continue
            if time.time() - path.stat().st_mtime < 20:
                continue  # still copying in
            try:
                p = probe(path)
            except Exception as e:  # noqa: BLE001 - a bad file shouldn't stop the loop
                log.warning("Skipping %s: ffprobe failed (%s)", path.name, e)
                continue
            rec = {
                "team_id": self.cfg.team_id, "host": self.cfg.host, "file_name": path.name, "local_path": key,
                "size_bytes": size, "duration_s": p.duration_s, "width": p.width, "height": p.height, "fps": p.fps,
                "seen_at": now(), "missing": False,
            }
            saved = self.db.table("engine_files").upsert(rec, on_conflict="host,local_path").execute().data[0]
            self._upload_thumb(saved["id"], path, p.duration_s or 0)
            log.info("Found film %s (%.0f s)", path.name, p.duration_s or 0)
            added += 1
        gone = [r["id"] for k, r in known.items() if k not in seen and not r["missing"]]
        if gone:
            self.db.table("engine_files").update({"missing": True}).in_("id", gone).execute()
        return added

    def _upload_thumb(self, file_id: str, path: Path, duration: float) -> None:
        try:
            jpg = thumbnail(path, duration * 0.3 if duration else 1, self.cfg.work / "thumbs" / f"{file_id}.jpg")
            dest = f"{self.cfg.team_id}/{file_id}.jpg"
            self.db.storage.from_("thumbs").upload(dest, jpg.read_bytes(), {"content-type": "image/jpeg", "upsert": "true"})
            self.db.table("engine_files").update({"thumb_path": dest}).eq("id", file_id).execute()
        except Exception as e:  # noqa: BLE001
            log.warning("Thumbnail failed for %s: %s", path.name, e)

    # ---------- jobs ----------

    def next_job(self) -> dict | None:
        rows = (
            self.db.table("engine_jobs").select("*").eq("team_id", self.cfg.team_id).eq("status", "queued")
            .order("created_at").limit(1).execute().data
        )
        if not rows:
            return None
        job = rows[0]
        # Claim it; if another engine got there first the update matches nothing.
        claimed = (
            self.db.table("engine_jobs").update({"status": "running", "host": self.cfg.host, "started_at": now()})
            .eq("id", job["id"]).eq("status", "queued").execute().data
        )
        return claimed[0] if claimed else None

    def set_progress(self, job: dict, x: float) -> None:
        """Progress is only for show: a Wi-Fi blip here must not kill an hour-long job."""
        try:
            self.db.table("engine_jobs").update({"progress": round(x, 3)}).eq("id", job["id"]).execute()
        except Exception as e:  # noqa: BLE001
            log.warning("Progress update failed (%s); carrying on", e)

    def run_job(self, job: dict) -> None:
        # Keep the Mac from idle-sleeping while a job runs (a closed lid still sleeps it).
        awake = None
        if sys.platform == "darwin" and shutil.which("caffeinate"):
            awake = subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())])
        try:
            if job["kind"] == "cut_clips":
                msg = self.cut_clips(job)
            elif job["kind"] == "find_makes":
                msg = self.find_makes(job)
            else:
                msg = f"Job kind {job['kind']} is not built yet."
            self.db.table("engine_jobs").update(
                {"status": "done", "progress": 1, "message": msg, "finished_at": now()}).eq("id", job["id"]).execute()
        except Exception as e:  # noqa: BLE001
            log.exception("Job %s failed", job["id"])
            self.db.table("engine_jobs").update(
                {"status": "error", "message": str(e)[:500], "finished_at": now()}).eq("id", job["id"]).execute()
            if job.get("game_id"):
                self.db.table("games").update({"film_status": "error", "film_message": str(e)[:300]}).eq("id", job["game_id"]).execute()
        finally:
            if awake:
                awake.terminate()

    def _film(self, job: dict) -> tuple[dict, dict, Path] | None:
        """The game and its film file on this Mac, or None if the game has no Mac film."""
        game = self.db.table("games").select("*").eq("id", job["game_id"]).single().execute().data
        if game["film_source"] != "mac" or not game["film_file_id"]:
            return None
        f = self.db.table("engine_files").select("*").eq("id", game["film_file_id"]).single().execute().data
        if f["host"] != self.cfg.host:
            # The film is on another Mac; hand the job back for that one.
            self.db.table("engine_jobs").update({"status": "queued", "host": None}).eq("id", job["id"]).execute()
            raise RuntimeError(f"Film is on {f['host']}, not {self.cfg.host}.")
        src = Path(f["local_path"])
        if not src.exists():
            raise RuntimeError(f"{src.name} is no longer in the inbox on {self.cfg.host}.")
        return game, f, src

    def find_makes(self, job: dict) -> str:
        """Read the scoreboard in the film, add a made-basket event for every score change, cut the clips."""
        film = self._film(job)
        if not film:
            return "Game has no Mac film linked."
        game, f, src = film
        self.db.table("games").update({"film_status": "processing", "film_message": "Reading the scoreboard…"}).eq("id", game["id"]).execute()

        def progress(x: float) -> None:
            self.set_progress(job, x * 0.5)

        log.info("Reading the scoreboard in %s", src.name)
        layouts = {"custom": Layout.from_json(game["scoreboard"])} if game.get("scoreboard") else LAYOUTS
        board, tl = read_film(src, layouts, f.get("width") or 1920, f.get("height") or 1080, f.get("duration_s"), progress)
        log.info("Scoreboard layout %s, readable %.0f%%", board, tl.readable * 100)
        if tl.readable < 0.1 or not tl.changes:
            msg = "Couldn't read a scoreboard in this film, so no made baskets were found."
            self.db.table("games").update({"film_status": "ready", "film_message": msg}).eq("id", game["id"]).execute()
            return msg

        home_final, away_final = tl.final()
        us = our_side(game, home_final, None if tl.home_only else away_final)

        # Start over on anything found automatically that the coach hasn't confirmed yet.
        old = (self.db.table("events").select("id, clip_path").eq("game_id", game["id"]).eq("source", "auto")
               .is_("confirmed_at", "null").execute().data)
        if old:
            paths = [r["clip_path"] for r in old if r.get("clip_path")]
            if paths:
                try:
                    self.db.storage.from_("clips").remove(paths)
                except Exception as e:  # noqa: BLE001
                    log.warning("Couldn't remove old clips: %s", e)
            self.db.table("events").delete().in_("id", [r["id"] for r in old]).execute()
        kept = (self.db.table("events").select("t_event_s, side").eq("game_id", game["id"]).eq("source", "auto")
                .execute().data)
        kept_keys = {(r["side"], round(float(r["t_event_s"] or 0))) for r in kept}

        score = {"home": 0, "away": 0}
        rows = []
        for c in tl.changes:
            score[c.side] = c.after
            side = "us" if c.side == us else "opp"
            if (side, round(c.t_first_after)) in kept_keys:
                continue
            start, end = clip_window(c)
            pts = c.points
            rows.append({
                "game_id": game["id"], "type": "ft_made" if pts == 1 else "made_fg",
                "title": None if 1 <= pts <= 3 else f"+{pts}: probably two scores",
                "t_start_s": round(start, 2), "t_event_s": round(c.t_first_after, 2), "t_end_s": round(end, 2),
                "period": c.period, "side": side, "points": pts, "source": "auto", "confidence": confidence(c),
                "clip_status": "pending",
                "extra": {
                    **({} if tl.home_only else
                       {"score_us": score[us], "score_opp": score["away" if us == "home" else "home"]}),
                    "board_hidden_s": round(c.gap, 1),
                    **({"board_jersey": c.jersey, "board_sure": c.jersey_sure} if c.jersey else {}),
                },
            })
        for i in range(0, len(rows), 100):
            self.db.table("events").insert(rows[i:i + 100]).execute()

        us_final, opp_final = (home_final, away_final) if us == "home" else (away_final, home_final)
        notes = [f"Found {len(rows)} made baskets on the scoreboard (final {us_final}-{opp_final})."]
        if tl.home_only:
            who = "our" if us == "home" else f"{game['opponent']}'s"
            notes = [f"Found {len(rows)} of {who} made baskets (final {home_final}). "
                     "The other team's score is cut off in this film, so their baskets couldn't be found."]
        elif game.get("our_score") is not None and (game["our_score"], game.get("opp_score")) != (us_final, opp_final):
            notes.append(f"The game says {game['our_score']}-{game.get('opp_score')}, so a score change may have been missed.")
        named = sum(1 for c in tl.changes if c.jersey)
        if named:
            notes.append(f"The scoreboard also showed who scored on {named} of them.")
        hidden = sum(1 for c in tl.changes if c.gap > 4)
        if hidden:
            notes.append(f"For {hidden} of them the scoreboard was dark for a while, so those clips are longer.")
        msg = " ".join(notes)
        log.info("%s vs %s: %s", game["game_date"], game["opponent"], msg)
        self.cut_clips(job, film=film, progress_from=0.5)
        self.db.table("games").update({"film_message": msg}).eq("id", game["id"]).execute()
        return msg

    def cut_clips(self, job: dict, film: tuple[dict, dict, Path] | None = None, progress_from: float = 0.0) -> str:
        film = film or self._film(job)
        if not film:
            return "Game has no Mac film linked."
        game, f, src = film

        events = (
            self.db.table("events").select("id, t_start_s, t_end_s, clip_status").eq("game_id", game["id"])
            .in_("clip_status", list(TODO_CLIP)).order("t_start_s").execute().data
        )
        duration = f.get("duration_s") or 0
        self.db.table("games").update({"film_status": "processing", "film_message": None}).eq("id", game["id"]).execute()
        done = failed = past_end = 0
        for i, ev in enumerate(events):
            start, end = float(ev["t_start_s"]), float(ev["t_end_s"])
            if duration and start >= duration:
                self.db.table("events").update({"clip_status": "error"}).eq("id", ev["id"]).execute()
                past_end += 1
                continue
            self.db.table("events").update({"clip_status": "cutting"}).eq("id", ev["id"]).execute()
            out = self.cfg.work / "clips" / game["id"] / f"{ev['id']}.mp4"
            try:
                cut_clip(src, start, min(end, duration) if duration else end, out, self.cfg.clip_height)
                dest = f"{self.cfg.team_id}/{game['id']}/{ev['id']}.mp4"
                self.db.storage.from_("clips").upload(dest, out.read_bytes(), {"content-type": "video/mp4", "upsert": "true"})
                self.db.table("events").update({"clip_status": "ready", "clip_path": dest}).eq("id", ev["id"]).execute()
                out.unlink(missing_ok=True)
                done += 1
            except Exception as e:  # noqa: BLE001
                log.warning("Clip %s failed: %s", ev["id"], e)
                self.db.table("events").update({"clip_status": "error"}).eq("id", ev["id"]).execute()
                failed += 1
            done_share = (i + 1) / len(events)
            self.set_progress(job, progress_from + (1 - progress_from) * done_share)

        msg = f"Cut {done} clips" + (f", {failed} failed" if failed else "") + "."
        notes = []
        if past_end:
            notes.append(f"{past_end} clips start after the film ends ({duration:.0f} s). Check the film or the clip times.")
        if failed:
            notes.append(f"{failed} clips failed to cut; see the engine log on {self.cfg.host}.")
        self.db.table("games").update({
            "film_status": "error" if failed and not done else "ready",
            "film_message": " ".join(notes) or None,
            "film_duration_s": duration or None,
        }).eq("id", game["id"]).execute()
        log.info("%s vs %s: %s", game["game_date"], game["opponent"], msg)
        return msg

    # ---------- loop ----------

    def tick(self) -> None:
        self.heartbeat()
        self.scan_inbox()
        while job := self.next_job():
            self.run_job(job)
            self.heartbeat()

    def resume_interrupted(self) -> None:
        """Jobs this Mac was running when the engine stopped (restart, crash, upgrade) go back in the queue."""
        rows = (
            self.db.table("engine_jobs").update({"status": "queued", "host": None, "progress": 0})
            .eq("team_id", self.cfg.team_id).eq("status", "running").eq("host", self.cfg.host).execute().data
        )
        if rows:
            log.info("Restarting %d job(s) that were cut off", len(rows))

    def run_forever(self) -> None:
        log.info("War Room engine %s on %s watching %s", __version__, self.cfg.host, self.cfg.inbox)
        try:
            self.resume_interrupted()
        except Exception:  # noqa: BLE001
            log.exception("Could not re-queue interrupted jobs")
        while True:
            try:
                self.tick()
            except Exception:  # noqa: BLE001 - network blips shouldn't kill the service
                log.exception("Loop error; retrying")
            time.sleep(self.cfg.poll_seconds)


def our_side(game: dict, home_final: int, away_final: int | None) -> str:
    """Which scoreboard side is us: from the final score when we know it, else home/away."""
    ours, theirs = game.get("our_score"), game.get("opp_score")
    if ours is not None and theirs is not None and ours != theirs:
        if home_final == ours and away_final in (theirs, None):
            return "home"
        if home_final == theirs and away_final in (ours, None):
            return "away"
    return "away" if game.get("location") == "away" else "home"
