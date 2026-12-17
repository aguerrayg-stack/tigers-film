"""Settings come from ~/.tigers-film/engine.env (written by `tigers-engine setup`) or the environment."""
from __future__ import annotations

import os
import re
import socket
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

CONFIG_DIR = Path.home() / ".tigers-film"
CONFIG_FILE = CONFIG_DIR / "engine.env"
DEFAULT_ROOT = Path.home() / "Movies" / "Tigers Film"


@dataclass(frozen=True)
class Config:
    supabase_url: str
    secret_key: str
    team_id: str
    inbox: Path
    work: Path
    host: str
    clip_height: int
    poll_seconds: int


def load() -> Config:
    load_dotenv(CONFIG_FILE)
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "TEAM_ID") if not os.environ.get(k)]
    if missing:
        raise SystemExit(f"Missing {', '.join(missing)}. Run `tigers-engine setup` first.")
    root = Path(os.environ.get("TIGERS_ROOT", DEFAULT_ROOT)).expanduser()
    return Config(
        supabase_url=re.sub(r"/(rest|auth|storage)/v1/?$", "", os.environ["SUPABASE_URL"].strip()).rstrip("/"),
        secret_key=os.environ["SUPABASE_SECRET_KEY"],
        team_id=os.environ["TEAM_ID"],
        inbox=Path(os.environ.get("TIGERS_INBOX", root / "Inbox")).expanduser(),
        work=Path(os.environ.get("TIGERS_WORK", root / ".work")).expanduser(),
        host=os.environ.get("ENGINE_HOST") or socket.gethostname().split(".")[0],
        clip_height=int(os.environ.get("CLIP_HEIGHT", "720")),
        poll_seconds=int(os.environ.get("POLL_SECONDS", "15")),
    )
