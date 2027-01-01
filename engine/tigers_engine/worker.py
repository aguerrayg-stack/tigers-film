"""The engine loop: report in, scan the inbox, run queued jobs.

Full game film never leaves the Mac. Only clips (under 50 MB each) and small
thumbnails go to Supabase Storage.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from supabase import Client, create_client

from . import __version__, graphic
from .config import Config
from .misses import FINDER, FPS, Make, clock_text, find_rebounds, find_shots, read_pieces, sort_shots
from .network import dropped, wait_when_offline
from .picks import READER, ZONES, pick_number, pick_spot, white_side, zone_of
from .scoreboard import LAYOUTS, Layout, clip_window, confidence, read_film
from .video import VIDEO_EXT, cut_clip, probe, thumbnail

log = logging.getLogger("tigers_engine")
TODO_CLIP = ("pending", "no_film", "error", "cutting")
SLOW = ("read_scorers", "find_misses")  # jobs that run for an hour or more; everything else goes ahead of them
MADE = ("made_fg", "ft_made")
MISSED = ("missed_fg", "ft_missed")
PIECE_S = 60  # film watched at a time when looking for missed shots


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Engine:
    def __init__(self, cfg: Config, db: Client | None = None):
        self.cfg = cfg
        self.db = db or wait_when_offline(create_client(cfg.supabase_url, cfg.secret_key))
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

    def next_job(self, quick_only: bool = False) -> dict | None:
        """The oldest queued job. Slow jobs take hours, so everything else goes ahead of them."""
        queued = (
            self.db.table("engine_jobs").select("*").eq("team_id", self.cfg.team_id).eq("status", "queued")
            .order("created_at").execute().data
        )
        rows = [r for r in queued if r["kind"] not in SLOW] or ([] if quick_only else queued)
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
            elif job["kind"] == "read_scorers":
                msg = self.read_scorers(job)
            elif job["kind"] == "find_misses":
                msg = self.find_misses(job)
            else:
                msg = f"Job kind {job['kind']} is not built yet."
            self.db.table("engine_jobs").update(
                {"status": "done", "progress": 1, "message": msg, "finished_at": now()}).eq("id", job["id"]).execute()
        except Exception as e:  # noqa: BLE001
            log.exception("Job %s failed", job["id"])
            why = "The internet dropped while saving. Start this again." if dropped(e) else str(e)
            self.db.table("engine_jobs").update(
                {"status": "error", "message": why[:500], "finished_at": now()}).eq("id", job["id"]).execute()
            if job.get("game_id") and job["kind"] not in SLOW:  # its clips are fine
                self.db.table("games").update({"film_status": "error", "film_message": why[:300]}).eq("id", job["game_id"]).execute()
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
        streamed = None if game.get("scoreboard") else graphic.find_graphic(src, f.get("duration_s"))
        layouts = {"custom": Layout.from_json(game["scoreboard"])} if game.get("scoreboard") else LAYOUTS
        size = (f.get("width") or 1920, f.get("height") or 1080, f.get("duration_s"), progress)
        board, tl = (streamed.samples, graphic.read_film(src, streamed, *size)) if streamed else read_film(src, layouts, *size)
        log.info("Scoreboard layout %s, readable %.0f%%", board, tl.readable * 100)
        if tl.readable < 0.1 or not tl.changes:
            msg = "Couldn't read a scoreboard in this film, so no made baskets were found."
            self.db.table("games").update({"film_status": "ready", "film_message": msg}).eq("id", game["id"]).execute()
            return msg

        home_final, away_final = tl.final()
        us = our_side(game, home_final, None if tl.home_only else away_final)

        # Start over on anything found automatically that the coach hasn't confirmed yet.
        old = (self.db.table("events").select("id, clip_path").eq("game_id", game["id"]).eq("source", "auto")
               .in_("type", MADE).is_("confirmed_at", "null").execute().data)
        self._remove_events(old)
        kept = (self.db.table("events").select("t_event_s, side").eq("game_id", game["id"]).eq("source", "auto")
                .in_("type", MADE).execute().data)
        kept_keys = {(r["side"], round(float(r["t_event_s"] or 0))) for r in kept}

        score = {"home": 0, "away": 0}
        rows = []
        for c in tl.changes:
            score[c.side] = c.after
            side = "us" if c.side == us else "opp"
            at = tl.basket_at(c)
            if (side, round(at)) in kept_keys:
                continue
            start, end = clip_window(c, tl.lag)
            pts = c.points
            rows.append({
                "game_id": game["id"], "type": "ft_made" if pts == 1 else "made_fg",
                "title": None if 1 <= pts <= 3 else f"+{pts}: probably two scores",
                "t_start_s": round(start, 2), "t_event_s": round(at, 2), "t_end_s": round(end, 2),
                "period": c.period, "side": side, "points": pts, "source": "auto", "confidence": confidence(c),
                "clip_status": "pending",
                "extra": {
                    **({} if tl.home_only else
                       {"score_us": score[us], "score_opp": score["away" if us == "home" else "home"]}),
                    "board_hidden_s": round(c.gap, 1),
                    # Where the film reader should look for the shot, when the score came up late
                    **({"make_between": [max(0.0, round(c.t_first_after - s, 1)) for s in (tl.lag[0], tl.lag[2])]} if tl.lag else {}),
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

    def _remove_events(self, old: list[dict]) -> None:
        paths = [r["clip_path"] for r in old if r.get("clip_path")]
        if paths:
            try:
                self.db.storage.from_("clips").remove(paths)
            except Exception as e:  # noqa: BLE001
                log.warning("Couldn't remove old clips: %s", e)
        ids = [r["id"] for r in old]
        for i in range(0, len(ids), 100):
            self.db.table("events").delete().in_("id", ids[i:i + 100]).execute()

    def cut_clips(self, job: dict, film: tuple[dict, dict, Path] | None = None, progress_from: float = 0.0,
                  progress_to: float = 1.0) -> str:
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
            self.set_progress(job, progress_from + (progress_to - progress_from) * done_share)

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

    def read_scorers(self, job: dict) -> str:
        """Read who made each basket off the jerseys in the film, and which zone it came from. Shots that only
        need a zone, misses too, are read again for that. Runs for hours, one shot at a time, in its own
        process; other jobs still run meanwhile, and a restart carries on where it stopped."""
        film = self._film(job)
        if not film:
            return "Game has no Mac film linked."
        game, f, src = film
        shots = (self.db.table("events").select("id, type, side, points, t_event_s, confirmed_at, jersey_read, shot_x, extra")
                 .eq("game_id", game["id"]).eq("source", "auto").in_("type", [*MADE, *MISSED]).order("t_event_s").execute().data)
        found = [e for e in shots if e["type"] in MADE]
        todo = [e for e in found if wants_reading(e)]
        zones = [e for e in shots if wants_zone(e) and e not in todo]
        if not todo and not zones:
            return "Nothing new to read: every basket from the field has a scorer or was read already."

        work = self.cfg.work / "scorers" / game["id"]
        work.mkdir(parents=True, exist_ok=True)
        outs = {e["id"]: work / f"{e['id']}-{round(float(e['t_event_s']) * 100)}-r{READER}z{ZONES}.json" for e in [*todo, *zones]}
        log.info("Reading scorers for %d baskets and only zones for %d shots in %s", len(todo), len(zones), src.name)
        makes = [float(e["t_event_s"]) for e in found if e["t_event_s"] is not None]  # all of them show the hoops
        task = {"film": str(src), "makes": makes, "baskets": [
            {"t": float(e["t_event_s"]), "between": (e["extra"] or {}).get("make_between"), "miss": e["type"] in MISSED,
             "out": str(outs[e["id"]])} for e in [*todo, *zones]]}
        coreml = self._use_coreml(src, float((todo or zones)[0]["t_event_s"]), work)
        ok = self._run_slow("scorers", {**task, "coreml": coreml}, work, job, list(outs.values()))
        if not ok and coreml:
            log.warning("The reader stopped on the graphics chip; carrying on with the processor")
            self._coreml_file().write_text(json.dumps({"coreml": False, "version": __version__}))
            ok = self._run_slow("scorers", {**task, "coreml": False}, work, job, list(outs.values()))
        reads = {i: json.loads(p.read_text()) for i, p in outs.items() if p.exists()}
        if not ok and len(reads) < len(outs):
            raise RuntimeError(f"The scorer reader stopped after {len(reads)} of {len(outs)} shots. "
                               f"Press Read scorers again to carry on; see the engine log on {self.cfg.host}.")

        home = "opp" if game.get("location") == "away" else "us"
        white = white_side([(e["side"], reads[e["id"]]) for e in [*todo, *(z for z in zones if z["type"] in MADE)]], home)
        rosters = self._rosters(game)
        named = sure = 0
        for e in todo:
            who, certain = pick_number(reads[e["id"]]["white" if white == e["side"] else "dark"], rosters.get(e["side"]))
            # The coach may have been confirming baskets all this time: take the event as it is now.
            fresh = self.db.table("events").select("extra, confirmed_at").eq("id", e["id"]).execute().data
            if not fresh or fresh[0]["confirmed_at"]:
                continue
            extra = {k: v for k, v in (fresh[0]["extra"] or {}).items() if k not in ("film_jersey", "film_sure")}
            extra["film_reader"] = READER
            # A new film's jerseys can fool the reader (Lopez's thin 5 read as 35), and on a streamed game
            # it searches a longer stretch: without a roster to rule numbers out, leave it a suggestion.
            certain = certain and (e["side"] in rosters or "make_between" not in extra)
            # So can a hoop it only knew by its looks: at Hanna 4 of 7 strong reads there were right.
            certain = certain and not reads[e["id"]].get("hoop_matched")
            if who:
                extra.update(film_jersey=who, film_sure=certain)
                named += 1
                sure += certain
            self.db.table("events").update({"extra": extra}).eq("id", e["id"]).is_("confirmed_at", "null").execute()
        placed = self._save_zones([*todo, *zones], reads, white, rosters)
        shutil.rmtree(work, ignore_errors=True)
        msg = (f"Read the film for {len(todo)} baskets: sure of {sure}, best guess on {named - sure}, no number on {len(todo) - named}. "
               if todo else "") + f"Read the zone of {placed} of {len(outs)} shots."
        log.info("%s vs %s: %s", game["game_date"], game["opponent"], msg)
        return msg

    def _save_zones(self, shots: list[dict], reads: dict[str, dict], white: str, rosters: dict[str, set[str]]) -> int:
        """Save the zone of each shot the film placed on the court, unless the coach or the Tally already has one.
        A zone the film gave before goes away when the film no longer stands by it."""
        found = any("spot" in m for r in reads.values() for c in ("white", "dark") for m in (r.get(c) or {}).get("maybe") or [])
        placed = 0
        for e in shots:
            read = reads.get(e["id"])
            fresh = self.db.table("events").select("side, points, type, jersey_read, confirmed_at, shot_x, extra").eq("id", e["id"]).execute().data
            if not read or not fresh or fresh[0]["side"] != e["side"] or not zone_open(fresh[0]):
                continue
            now_ = fresh[0]
            before = (now_["extra"] or {}).get("shot_spot_by") == "film"
            if not found and not before:
                continue  # the court lines weren't found, so leave these to be read again some day
            seen = read.get("white" if white == e["side"] else "dark")
            who = now_["jersey_read"] if now_["confirmed_at"] else pick_number(seen, rosters.get(e["side"]))[0]
            worth = None if now_["type"] in MISSED else 2 if (now_["extra"] or {}).get("play") == "and_one" else now_["points"]
            spot = pick_spot(seen, who, worth)
            zone = spot and zone_of(*spot, worth)
            extra = {k: v for k, v in (now_["extra"] or {}).items() if not before or k not in ("shot_zone", "shot_spot_by")}
            change: dict = {"extra": {**extra, "film_zones": ZONES}}
            if before:
                change.update(shot_x=None, shot_y=None, zone=None)
            if zone:
                change.update(shot_x=spot[0], shot_y=spot[1], zone=zone[1])
                change["extra"].update(shot_zone=zone[0], shot_spot_by="film")
                placed += 1
            self.db.table("events").update(change).eq("id", e["id"]).execute()
        return placed

    def find_misses(self, job: dict) -> str:
        """Watch the film for shots, take out the ones that went in, cut a clip of each miss and read who shot it."""
        film = self._film(job)
        if not film:
            return "Game has no Mac film linked."
        game, f, src = film
        found = (self.db.table("events").select("side, points, t_event_s, period, extra")
                 .eq("game_id", game["id"]).eq("source", "auto").in_("type", MADE).order("t_event_s").execute().data)
        makes = [score_change(e) for e in found if counts_as_make(e)]
        if len(makes) < 4:
            return "Find the made baskets first: missed shots are the shots the scoreboard didn't count."
        length = f.get("duration_s") or makes[-1].t + 60
        start, end = max(0.0, makes[0].t - 5 * 60), min(float(length), makes[-1].t + 4 * 60)

        work = self.cfg.work / "misses" / game["id"]
        work.mkdir(parents=True, exist_ok=True)
        # Named by film and minute, so pieces already watched are used again when the job is cut off
        key = f"{game['film_file_id'][:8]}-{f.get('size_bytes') or 0}-f{FINDER}"
        minutes = range(int(start // PIECE_S), int(-(-end // PIECE_S)))
        pieces = [{"start": m * PIECE_S, "dur": PIECE_S, "out": str(work / f"{key}-{m}.json")} for m in minutes]
        log.info("Watching %d minutes of %s for missed shots", len(pieces), src.name)
        looks = [m.t for m in makes[:: max(1, len(makes) // 12)]][:12]
        task = {"film": str(src), "duration": f.get("duration_s"), "scoreboard": game.get("scoreboard"), "looks": looks,
                "makes": [m.t for m in makes], "pieces": pieces, "gym": str(work / f"gym-f{FINDER}.json")}
        outs = [Path(p["out"]) for p in pieces]
        if not self._run_slow("shots", task, work, job, outs, share=0.6):
            done = sum(p.exists() for p in outs)
            raise RuntimeError(f"Watching the film stopped after {done} of {len(outs)} minutes. "
                               f"Press Find missed shots again to carry on; see the engine log on {self.cfg.host}.")

        seen = read_pieces([json.loads(p.read_text()) for p in outs])
        everything = find_shots(seen)
        shots, sided = sort_shots(everything, seen.clock, makes)
        misses = [s for s in shots if s.kind in ("fg", "ft") and not s.made]
        find_rebounds(everything, seen, [s for s in misses if s.kind == "fg" and not s.fouled])
        sides = {m.side for m in makes}
        one_team = next(iter(sides)) if len(sides) == 1 else None
        if one_team and sided:
            # The other team's score isn't in the picture, so there is no telling their makes from their misses
            misses = [s for s in misses if s.side == one_team]

        old = (self.db.table("events").select("*").eq("game_id", game["id"])
               .eq("source", "auto").in_("type", MISSED).execute().data)
        used = {r["event_id"] for table in ("event_tags", "playlist_items", "annotations")
                for r in self.db.table(table).select("event_id, events!inner(game_id)")
                .eq("events.game_id", game["id"]).execute().data}
        touched = [e for e in old if worked_on(e) or e["id"] in used]
        self._remove_events([e for e in old if e not in touched])
        rows = [miss_event(game["id"], s) for s in misses if not any(abs(float(e["t_event_s"]) - s.t) < 1.5 for e in touched)]
        for i in range(0, len(rows), 100):
            self.db.table("events").insert(rows[i:i + 100]).execute()
        self._add_rebounds(touched, misses)
        self.cut_clips(job, film=film, progress_from=0.6, progress_to=0.7)
        if game.get("film_message"):  # what the made baskets job said; cutting clears it
            self.db.table("games").update({"film_message": game["film_message"]}).eq("id", game["id"]).execute()
        shooters = self._read_shooters(job, game, src, makes, work, seen.rims)
        shutil.rmtree(work, ignore_errors=True)

        fg = sum(s.kind == "fg" for s in misses)
        ft = len(misses) - fg
        msg = f"Found {fg} missed shot{'s' * (fg != 1)} and {ft} missed free throw{'s' * (ft != 1)}."
        fouled = sum(s.fouled for s in misses)
        if fouled:
            msg += f" A foul was probably called on {fouled} of the shots."
        if one_team and sided:
            who = game["opponent"] if one_team == "opp" else "your team" if game.get("kind") != "scouting" else game.get("other_team") or "the other team"
            msg += f" These are only {who}'s: the other team's score is cut off in this film."
        elif not sided:
            msg += " The film didn't show which team shot at which hoop, so pick the team on each one."
        plain = sum(s.rebound is not None for s in misses)
        if plain:
            msg += f" Saw which team got the rebound on {plain} of them."
        msg += shooters
        log.info("%s vs %s: %s", game["game_date"], game["opponent"], msg)
        return msg

    def _add_rebounds(self, kept: list[dict], misses: list) -> None:
        """Give the misses the coach already worked on the rebounds seen this time. What the coach said about
        a rebound is kept apart from it, so nothing of theirs changes."""
        for e in kept:
            s = min(misses, key=lambda s: abs(s.t - float(e["t_event_s"])), default=None)
            if s is None or abs(s.t - float(e["t_event_s"])) >= 1.5:
                continue
            fresh = self.db.table("events").select("extra").eq("id", e["id"]).execute().data
            if fresh and (fresh[0]["extra"] or {}).get("film_rebound") != s.rebound:
                extra = {k: v for k, v in (fresh[0]["extra"] or {}).items() if k not in ("film_rebound", "film_rebounder", "film_rebounder_reader")}
                if s.rebound:
                    extra["film_rebound"] = s.rebound
                self.db.table("events").update({"extra": extra}).eq("id", e["id"]).execute()

    def _read_shooters(self, job: dict, game: dict, src: Path, makes: list[Make], work: Path, rims: dict) -> str:
        """Read who took each missed shot. Always a suggestion for the coach to tap: on the first film it was
        checked on, 28 of its 33 strongest reads were right. The misses are saved by now, so a problem here
        must not fail the job."""
        todo = (self.db.table("events").select("id, side, t_event_s, extra").eq("game_id", game["id"])
                .eq("source", "auto").eq("type", "missed_fg").is_("confirmed_at", "null").order("t_event_s").execute().data)
        todo = [e for e in todo if e["side"] in ("us", "opp") and e["t_event_s"] is not None
                and not (e["extra"] or {}).get("rejected") and (e["extra"] or {}).get("film_reader") != READER]
        if not todo:
            return ""
        # Named by film second, because a restart gives the misses new ids
        outs = {e["id"]: work / f"shooter-{round(float(e['t_event_s']) * 100)}-r{READER}z{ZONES}.json" for e in todo}
        try:
            coreml = self._use_coreml(src, float(todo[0]["t_event_s"]), work)
            task = {"film": str(src), "makes": [m.t for m in makes], "gym": str(work / f"gym-f{FINDER}.json"), "baskets": [
                {"t": float(e["t_event_s"]), "miss": True, "out": str(outs[e["id"]])} for e in todo]}
            log.info("Reading the shooter on %d missed shots", len(todo))
            files = list(outs.values())
            if not self._run_slow("scorers", {**task, "coreml": coreml}, work, job, files, share=0.2, start=0.7) and coreml:
                self._run_slow("scorers", {**task, "coreml": False}, work, job, files, share=0.2, start=0.7)
            reads = {i: json.loads(p.read_text()) for i, p in outs.items() if p.exists()}
            white = white_side([(e["side"], reads[e["id"]]) for e in todo if e["id"] in reads],
                               "opp" if game.get("location") == "away" else "us")
            rosters, named = self._rosters(game), 0
            for e in todo:
                if e["id"] not in reads:
                    continue
                who, _ = pick_number(reads[e["id"]]["white" if white == e["side"] else "dark"], rosters.get(e["side"]))
                # The coach may have been working on these meanwhile: take the event as it is now
                fresh = self.db.table("events").select("extra, side, confirmed_at").eq("id", e["id"]).execute().data
                if not fresh or fresh[0]["confirmed_at"] or fresh[0]["side"] != e["side"]:
                    continue
                extra = {k: v for k, v in (fresh[0]["extra"] or {}).items() if k not in ("film_jersey", "film_sure")}
                extra["film_reader"] = READER
                if who:
                    extra.update(film_jersey=who, film_sure=False)
                    named += 1
                self.db.table("events").update({"extra": extra}).eq("id", e["id"]).is_("confirmed_at", "null").execute()
            placed = self._save_zones(todo, reads, white, rosters)
        except Exception as e:  # noqa: BLE001
            log.warning("Couldn't read the shooters: %s", e)
            return " The shooters couldn't be read this time."
        return f" Suggested a shooter on {named} of them" + (f", and read the zone of {placed}." if placed else ".") + self._read_rebounders(job, game, src, work, rims, white, coreml, rosters)

    def _read_rebounders(self, job: dict, game: dict, src: Path, work: Path, rims: dict, white: str, coreml: bool,
                         rosters: dict[str, set[str]]) -> str:
        """Read who got each rebound the team in white got. Only a suggestion for the coach to tap. Dark jerseys
        are left blank: only about half of those were right on the first film it was checked on."""
        def got_by(e: dict) -> str | None:
            kind = (e["extra"] or {}).get("film_rebound")
            return {"off": e["side"], "def": "opp" if e["side"] == "us" else "us"}.get(kind)

        try:
            rows = (self.db.table("events").select("id, side, t_event_s, extra").eq("game_id", game["id"])
                    .eq("source", "auto").eq("type", "missed_fg").order("t_event_s").execute().data)
            todo = [e for e in rows if e["side"] in ("us", "opp") and e["t_event_s"] is not None and got_by(e) == white
                    and not e["extra"].get("rejected") and not e["extra"].get("rebound")
                    and e["extra"].get("film_rebounder_reader") != READER]
            if not todo:
                return ""
            outs = {e["id"]: work / f"rebound-{round(float(e['t_event_s']) * 100)}-r{READER}.json" for e in todo}

            def rim(t: float) -> list[float] | None:
                near = [f for f in range(round(t * FPS) - 20, round(t * FPS) + 21) if f in rims]
                return [float(v) for v in rims[min(near, key=lambda f: abs(f - t * FPS))]] if near else None

            task = {"film": str(src), "baskets": [{"t": float(e["t_event_s"]), "rebound": True, "rim": rim(float(e["t_event_s"])),
                                                   "out": str(outs[e["id"]])} for e in todo]}
            log.info("Reading who got the rebound on %d missed shots", len(todo))
            files = list(outs.values())
            if not self._run_slow("scorers", {**task, "coreml": coreml}, work, job, files, share=0.1, start=0.9) and coreml:
                self._run_slow("scorers", {**task, "coreml": False}, work, job, files, share=0.1, start=0.9)
            named = 0
            for e in todo:
                if not outs[e["id"]].exists():
                    continue
                who, _ = pick_number(json.loads(outs[e["id"]].read_text()), rosters.get(white))
                # The coach may have been working on these meanwhile: take the event as it is now
                fresh = self.db.table("events").select("extra, side").eq("id", e["id"]).execute().data
                if not fresh or got_by(fresh[0]) != white:
                    continue
                extra = {k: v for k, v in fresh[0]["extra"].items() if k != "film_rebounder"}
                extra["film_rebounder_reader"] = READER
                if who:
                    extra["film_rebounder"] = who
                    named += 1
                self.db.table("events").update({"extra": extra}).eq("id", e["id"]).execute()
            return f" Suggested who got the rebound on {named}, for the team in white."
        except Exception as e:  # noqa: BLE001 - the misses and shooters are saved by now
            log.warning("Couldn't read the rebounders: %s", e)
            return " The rebounders couldn't be read this time."

    def _rosters(self, game: dict) -> dict[str, set[str]]:
        """Jersey numbers for each side that has a real list of players: this game's box score, or for the
        opponent the roster the coach typed in."""
        out: dict[str, set[str]] = {}
        for r in (self.db.table("player_game_stats").select("side, jersey_number").eq("game_id", game["id"])
                  .eq("is_team_total", False).execute().data):
            if r["jersey_number"]:
                out.setdefault(r["side"], set()).add(str(r["jersey_number"]).strip())
        if len(out.get("opp", ())) < 5:
            out["opp"] = {str(r["jersey_number"]).strip() for r in (
                self.db.table("players").select("jersey_number").eq("team_id", self.cfg.team_id).eq("is_opponent", True)
                .eq("season", game["season"]).eq("opponent_name", game["opponent"]).execute().data)}
        return {side: nums for side, nums in out.items() if len(nums) >= 5}

    def _coreml_file(self) -> Path:
        return self.cfg.work / "scorers" / "graphics-chip.json"

    def _use_coreml(self, src: Path, t: float, work: Path) -> bool:
        """Try the graphics chip once per engine version, in a process of its own."""
        saved = self._coreml_file()
        try:
            d = json.loads(saved.read_text())
            if d.get("version") == __version__:
                return bool(d["coreml"])
        except (OSError, ValueError, KeyError):
            pass
        answer, spec = work / "check.answer", work / "check.task"
        answer.unlink(missing_ok=True)
        spec.write_text(json.dumps({"film": str(src), "check_coreml": max(1.0, t - 3), "answer": str(answer)}))
        try:
            subprocess.run([sys.executable, "-m", "tigers_engine.scorers", str(spec)], timeout=900)
            use = bool(json.loads(answer.read_text())["coreml"])
        except (subprocess.TimeoutExpired, OSError, ValueError, KeyError):
            use = False
        log.info("Reading jerseys on the %s", "graphics chip" if use else "processor")
        saved.write_text(json.dumps({"coreml": use, "version": __version__}))
        return use

    def _run_slow(self, module: str, task: dict, work: Path, job: dict, outs: list[Path], share: float = 1.0,
                  start: float = 0.0) -> bool:
        """Run a slow reader in its own process, and keep doing the quick jobs meanwhile."""
        spec = work / "read.task"
        spec.write_text(json.dumps(task))
        proc = subprocess.Popen([sys.executable, "-m", f"tigers_engine.{module}", str(spec)])
        shown = -1
        try:
            while proc.poll() is None:
                time.sleep(self.cfg.poll_seconds)
                done = sum(p.exists() for p in outs)
                if done != shown:
                    self.set_progress(job, start + share * done / len(outs))
                    shown = done
                try:
                    self.heartbeat()
                    self.scan_inbox()
                    while quick := self.next_job(quick_only=True):
                        self.run_job(quick)
                except Exception as e:  # noqa: BLE001 - a Wi-Fi blip must not stop the slow job
                    log.warning("Couldn't check for other jobs (%s); still reading the film", e)
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait()
        return proc.returncode == 0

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
                # A job cut off by that error would otherwise show as running forever
                try:
                    self.resume_interrupted()
                except Exception:  # noqa: BLE001
                    log.exception("Could not re-queue interrupted jobs")
            time.sleep(self.cfg.poll_seconds)


def wants_reading(e: dict) -> bool:
    """Baskets from the field with no scorer yet. A +1 is a free throw, a +4 is two scores in one clip,
    and after a dark scoreboard we don't know when the shot was."""
    x = e.get("extra") or {}
    return (not e["confirmed_at"] and e.get("side") in ("us", "opp") and e.get("points") in (2, 3)
            and e.get("t_event_s") is not None and not x.get("rejected")
            and float(x.get("board_hidden_s") or 0) <= 4 and x.get("film_reader") != READER)


def zone_open(e: dict) -> bool:
    """The coach hasn't picked, or cleared, this shot's zone, and neither has the Tally."""
    by = (e.get("extra") or {}).get("shot_spot_by")
    return by == "film" or (by is None and e.get("shot_x") is None)


def wants_zone(e: dict) -> bool:
    """Shots from the field the film hasn't been asked about yet, whether or not the scorer is known."""
    x = e.get("extra") or {}
    fg = e.get("points") in (2, 3) and not str(x.get("play") or "").startswith("ft") if e["type"] in MADE else e["type"] == "missed_fg"
    return (fg and e.get("side") in ("us", "opp") and e.get("t_event_s") is not None and not x.get("rejected")
            and float(x.get("board_hidden_s") or 0) <= 4 and x.get("film_zones") != ZONES and zone_open(e))


def counts_as_make(e: dict) -> bool:
    return (e.get("side") in ("us", "opp") and (e.get("points") or 0) > 0 and e.get("t_event_s") is not None
            and not (e.get("extra") or {}).get("rejected"))


def score_change(e: dict) -> Make:
    """When the ball can have gone in for a made basket: just before a gym's scoreboard changed, or in
    the stretch a late score graphic leaves open."""
    x, t = e.get("extra") or {}, float(e["t_event_s"])
    between = x.get("make_between")
    if between:
        # t is already moved back by the usual delay
        return Make(t, float(between[0]), float(between[1]), e["side"], e["points"], e.get("period"), usual=0.0)
    hidden = float(x.get("board_hidden_s") or 0)
    return Make(t, t - 5.5 - (hidden if hidden > 4 else 0), t - 0.4, e["side"], e["points"], e.get("period"))


def worked_on(e: dict) -> bool:
    """Whether the coach has changed anything on a miss. Whatever the engine didn't write itself counts, so a
    new kind of edit is safe before anyone thinks of it here."""
    columns = ("confirmed_at", "title", "note", "jersey_read", "player_id", "assist_player_id", "defender_player_id",
               "shot_x", "shot_y", "zone")
    mine = ["finder", "fouled"]
    if (e["extra"] or {}).get("shot_spot_by") == "film":  # the engine put that zone there
        columns = columns[:-3]
        mine += ["shot_zone", "shot_spot_by"]
    return any(e.get(c) is not None for c in columns) or any(
        v not in (None, False) and k not in mine and not k.startswith("film_") for k, v in (e["extra"] or {}).items())


def miss_event(game_id: str, s) -> dict:
    ft = s.kind == "ft"
    return {
        "game_id": game_id, "type": "ft_missed" if ft else "missed_fg", "title": None,
        "t_start_s": round(max(0.0, s.t - (5 if ft else 8)), 2), "t_event_s": round(s.t, 2), "t_end_s": round(s.t + 4, 2),
        "period": s.period, "game_clock": clock_text(s.clock), "side": s.side, "points": None, "source": "auto",
        "clip_status": "pending", "extra": {"finder": FINDER, **({"fouled": True} if s.fouled else {}),
                                              **({"film_rebound": s.rebound} if s.rebound else {})},
    }


def our_side(game: dict, home_final: int, away_final: int | None) -> str:
    """Which scoreboard side is us: from the final score when we know it, else home/away."""
    ours, theirs = game.get("our_score"), game.get("opp_score")
    if ours is not None and theirs is not None and ours != theirs:
        if home_final == ours and away_final in (theirs, None):
            return "home"
        if home_final == theirs and away_final in (ours, None):
            return "away"
    return "away" if game.get("location") == "away" else "home"
