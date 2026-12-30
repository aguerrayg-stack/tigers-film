"""tigers-engine: setup | run | once | install-service | uninstall-service"""
from __future__ import annotations

import argparse
import getpass
import logging
import os
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

from . import config
from .video import need_ffmpeg

LABEL = "com.tigersfilm.engine"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def cmd_setup(_: argparse.Namespace) -> None:
    print("War Room engine setup. Values are saved to", config.CONFIG_FILE)
    url = input("Supabase project URL (https://xxxx.supabase.co): ").strip()
    key = getpass.getpass("Supabase secret key (Project Settings > API Keys; stays on this Mac): ").strip()
    team = input("Team ID (shown on the app's Roster page): ").strip()
    root = input(f"Film folder [{config.DEFAULT_ROOT}]: ").strip() or str(config.DEFAULT_ROOT)
    config.CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    config.CONFIG_FILE.write_text(
        f"SUPABASE_URL={url}\nSUPABASE_SECRET_KEY={key}\nTEAM_ID={team}\nTIGERS_ROOT={root}\n"
    )
    os.chmod(config.CONFIG_FILE, 0o600)
    inbox = Path(root).expanduser() / "Inbox"
    inbox.mkdir(parents=True, exist_ok=True)
    print(f"Done. Drop game film into: {inbox}")


def _engine():
    from .worker import Engine
    need_ffmpeg()
    return Engine(config.load())


def cmd_run(_: argparse.Namespace) -> None:
    _engine().run_forever()


def cmd_once(_: argparse.Namespace) -> None:
    _engine().tick()


def cmd_join(args: argparse.Namespace) -> None:
    from .video import join, probe
    need_ffmpeg()
    parts = [Path(p).expanduser() for p in args.parts]
    for p in parts:
        if not p.is_file():
            raise SystemExit(f"Not found: {p}")
    root = Path(os.environ.get("TIGERS_ROOT", config.DEFAULT_ROOT)).expanduser()
    if config.CONFIG_FILE.exists():
        for line in config.CONFIG_FILE.read_text().splitlines():
            if line.startswith("TIGERS_ROOT="):
                root = Path(line.split("=", 1)[1]).expanduser()
    name = args.name or parts[0].stem.replace("First_Half", "Full").replace("first half", "full game")
    # Build outside the inbox, then move in, so the engine never sees a half-written file.
    tmp = root / ".work" / f"{name}.mp4"
    print(f"Joining {len(parts)} parts...")
    for p in parts:
        d = probe(p).duration_s or 0
        print(f"  {p.name}  {int(d // 60)}:{int(d % 60):02d}")
    join(parts, tmp)
    dest = root / "Inbox" / tmp.name
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp.replace(dest)
    d = probe(dest).duration_s or 0
    print(f"Done: {dest} ({int(d // 60)}:{int(d % 60):02d}). It shows up in the app within a minute.")


def cmd_install_service(_: argparse.Namespace) -> None:
    if sys.platform != "darwin":
        raise SystemExit("install-service is for macOS. Elsewhere, run `tigers-engine run` under your own supervisor.")
    exe = shutil.which("tigers-engine") or sys.argv[0]
    logs = config.CONFIG_DIR / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    path = os.environ.get("PATH", "") + ":/opt/homebrew/bin:/usr/local/bin"
    PLIST.write_bytes(plistlib.dumps({
        "Label": LABEL,
        "ProgramArguments": [exe, "run"],
        "RunAtLoad": True,
        "KeepAlive": True,
        "EnvironmentVariables": {"PATH": path},
        "StandardOutPath": str(logs / "engine.log"),
        "StandardErrorPath": str(logs / "engine.log"),
        "ProcessType": "Standard",
    }))
    subprocess.run(["launchctl", "unload", str(PLIST)], capture_output=True)
    subprocess.run(["launchctl", "load", "-w", str(PLIST)], check=True)
    print(f"Engine starts at login and is running now. Log: {logs / 'engine.log'}")


def cmd_uninstall_service(_: argparse.Namespace) -> None:
    if PLIST.exists():
        subprocess.run(["launchctl", "unload", "-w", str(PLIST)], capture_output=True)
        PLIST.unlink()
    print("Engine service removed.")


def cmd_export_labels(_: argparse.Namespace) -> None:
    """Save each game's made baskets and missed shots (with the players the coach confirmed) and box score
    as JSON under the film folder, so they can be used to train and check the jersey reader."""
    import json

    eng = _engine()
    out_dir = eng.cfg.inbox.parent / ".labels"
    out_dir.mkdir(parents=True, exist_ok=True)
    games = eng.db.table("games").select("*").eq("team_id", eng.cfg.team_id).execute().data
    for g in games:
        events = eng.db.table("events").select("*").eq("game_id", g["id"]).order("t_start_s").execute().data
        if not events:
            continue
        stats = eng.db.table("player_game_stats").select("*").eq("game_id", g["id"]).execute().data
        film = None
        if g.get("film_file_id"):
            rows = eng.db.table("engine_files").select("*").eq("id", g["film_file_id"]).execute().data
            film = rows[0] if rows else None
        path = out_dir / f"{g['game_date']} {g['opponent']}.json".replace("/", "-")
        path.write_text(json.dumps({"game": g, "film": film, "events": events, "stats": stats}, indent=1, default=str))
        done = sum(1 for e in events if e.get("confirmed_at"))
        print(f"{path.name}: {len(events)} clips, {done} confirmed")
    print(f"Saved to {out_dir}")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    p = argparse.ArgumentParser(prog="tigers-engine", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name, fn, help_ in [
        ("setup", cmd_setup, "save Supabase settings and create the film inbox"),
        ("run", cmd_run, "watch the inbox and run jobs until stopped"),
        ("once", cmd_once, "scan the inbox and run queued jobs once"),
        ("join", cmd_join, "join film parts (1st half, 2nd half) into one file in the inbox"),
        ("export-labels", cmd_export_labels, "save confirmed scorers and shooters as training labels"),
        ("install-service", cmd_install_service, "start the engine automatically at login (macOS)"),
        ("uninstall-service", cmd_uninstall_service, "stop starting at login"),
    ]:
        sp = sub.add_parser(name, help=help_)
        sp.set_defaults(fn=fn)
        if name == "join":
            sp.add_argument("parts", nargs="+", help="film files in game order (drag them into Terminal)")
            sp.add_argument("--name", help="name for the joined file, without extension")
    args = p.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
