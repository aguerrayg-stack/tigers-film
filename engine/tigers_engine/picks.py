"""Turn what the film reader saw (scorers.py) into a scorer for each basket.

Kept apart from the reader so the engine doesn't need the vision libraries loaded to run."""
from __future__ import annotations

READER = 4  # goes up when the reader changes enough that old reads should be redone
SURE = 0.7  # how much of the evidence the winning number needs before the app fills it in by itself


def white_side(reads: list[tuple[str, dict]], home: str) -> str:
    """Which side ("us"/"opp") wore white. The home team does by rule, unless the film clearly says
    otherwise: the player who had the ball last before each make is almost always the scorer."""
    n = 0
    for side, r in reads:
        w, d = r.get("white"), r.get("dark")
        lw, ld = w["let_go"] if w else -1.0, d["let_go"] if d else -1.0
        if lw != ld:
            n += 1 if (lw > ld) == (side == "us") else -1
    if abs(n) >= max(4, 0.3 * len(reads)):
        return "us" if n > 0 else "opp"
    return home


def pick_number(read: dict | None, roster: set[str] | None = None) -> tuple[str | None, bool]:
    """(jersey number, sure). Only numbers on the roster count, when we have one."""
    read = read or {}
    share: dict[str, float] = {}
    for m in read.get("maybe") or [{"chance": 1.0, "votes": read.get("votes") or {}}]:
        votes = {z: v for z, v in m["votes"].items() if not roster or z in roster}
        for z, v in votes.items():  # a few faint votes settle little, so most of that player's chance goes unspent
            share[z] = share.get(z, 0.0) + m["chance"] * v / (sum(votes.values()) + 0.35)
    if not share:
        return None, False
    who = max(share, key=lambda z: share[z])
    return (who, share[who] >= SURE) if share[who] > 0.1 else (None, False)
