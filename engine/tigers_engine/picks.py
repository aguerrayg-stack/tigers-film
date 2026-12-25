"""Turn what the film reader saw (scorers.py) into a scorer for each basket.

Kept apart from the reader so the engine doesn't need the vision libraries loaded to run."""
from __future__ import annotations

READER = 1  # goes up when the reader changes enough that old reads should be redone
SURE = 3.0  # votes the winning number needs before the app fills it in by itself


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
    votes = {z: v for z, v in ((read or {}).get("votes") or {}).items() if not roster or z in roster}
    if sum(votes.values()) <= 0.15:
        return None, False
    who = max(votes, key=lambda z: votes[z])
    return who, votes[who] >= SURE
