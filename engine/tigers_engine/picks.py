"""Turn what the film reader saw (scorers.py) into a scorer for each basket.

Kept apart from the reader so the engine doesn't need the vision libraries loaded to run."""
from __future__ import annotations

import math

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


# ---------- zones ----------

ZONES = 1  # goes up when zones are read better, so they get read again
THREE_R, LANE, FT_LINE, LOW, CORNER = 19.75, 6.0, 13.75, 7.0, 3.0
OFF_LINE = 4.0  # a two this far behind the line, or a three this far inside it, was somebody else


def pick_spot(read: dict | None, number: str | None = None, points: int | None = None) -> list[float] | None:
    """Where the shooter stood, in feet from the rim. When we know his number, the player wearing it counts for more.
    Nobody made a three from inside the line, so whoever stood there isn't the shooter."""
    best, spot = 0.0, None
    for m in (read or {}).get("maybe") or []:
        votes = m.get("votes") or {}
        if m.get("spot") and not zone_of(*m["spot"], points):
            continue
        w = m["chance"] * (0.2 + (votes.get(number, 0.0) / (sum(votes.values()) + 0.35) if number else 0.0))
        if w > best:
            best, spot = w, m.get("spot")
    return spot


def zone_of(x: float, y: float, points: int | None = None) -> tuple[str, str] | None:
    """(zone, kind of zone), named as in the web app (web/src/lib/zones.ts and shots.ts). None when the spot
    can't be right for what the shot was worth."""
    out = math.hypot(x, y) if y > 0 else abs(x)
    if points == 3 and out < THREE_R - OFF_LINE or points == 2 and out > THREE_R + OFF_LINE:
        return None
    side = "left" if x < 0 else "right"
    if points == 3 or points != 2 and out >= THREE_R:
        if y <= CORNER:
            return f"corner3_{side}", "corner3"
        return ("top3", "top3") if abs(math.degrees(math.atan2(x, y))) < 22.5 else (f"wing3_{side}", "wing3")
    if abs(x) <= LANE:
        if y > FT_LINE:
            return "top_key", "midrange"
        return (f"paint_low_{side}", "paint") if y > LOW else (f"paint_top_{side}", "rim")
    return (f"wing_mid_{side}" if y > LOW else f"baseline_{side}"), "midrange"
