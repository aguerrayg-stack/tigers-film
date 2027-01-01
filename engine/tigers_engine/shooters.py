"""Read who took a shot that didn't go in, from the film.

A made basket is read back from the moment the ball drops through the rim (scorers.py). A miss has no
such moment: the ball can bounce on the rim several times, or never reach it. So this starts from when
the shot finder saw the ball get to the hoop, follows the ball back from its first touch to the last
player who had it, and reads that player's number the same way.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .court import Court
from .gym import Gym
from .picks import READER
from .scorers import (BALL, FPS, HOOP_EVERY, RIM, RIM_EVERY, Models, _describe, _path_back, _rims, _shrink, _tracks,
                      add_court_rims, film_frames, match_hoop, name_shooter, only_real_rims, place)

BEFORE = 6.0  # seconds of film before the shot: a player is often easier to read before he shoots
AFTER = 0.8


def _arrival(balls: dict[int, list], rim_at, at: int) -> tuple[int, float] | None:
    """The frame near `at` where the ball first got to the hoop, and how many rims away it was."""
    for reach in (1.7, 2.6, 4.0):
        near = [f for f in range(at - 10, at + 13) for b in balls.get(f, ()) if b[4] > 0.25 and _off(b, rim_at(f)) < reach]
        if near:
            return min(near), reach
    return None


def _off(b: list, rim: list[float]) -> float:
    x, y, w, h = rim
    return max(abs((b[0] + b[2]) / 2 - x) / w, abs((b[1] + b[3]) / 2 - y) / h)


@dataclass
class Seen:
    """What the models found in the seconds around a shot. Frames count from `start`."""
    start: float
    at: int  # the frame the shot finder saw the ball at the hoop
    finds: dict[int, list] = field(default_factory=dict)
    people: list[tuple[int, list[dict]]] = field(default_factory=list)
    reads: np.ndarray = field(default_factory=lambda: np.zeros((0, 22), np.float32))


def look(models: Models, film: Path, t: float, hoops: list[dict] | Gym | None = None, court: Court | None = None) -> Seen:
    start = max(0.0, t - BEFORE)
    s = Seen(start, round((t - start) * FPS))
    crops: list[np.ndarray] = []
    court_rims: dict[int, list[float]] = {}
    for i, im in enumerate(film_frames(film, start, t - start + AFTER)):
        near = i >= s.at - 115
        if near:
            s.finds[i] = models.ball_and_rim(im)
            if court and court.ends and i % RIM_EVERY == 0 and (rim := court.rim(im)):
                court_rims[i] = rim
            if hoops and i % HOOP_EVERY == 0 and not any(b[5] == RIM and b[4] > 0.3 for b in s.finds[i]):
                if rim := hoops.rim(im) if isinstance(hoops, Gym) else match_hoop(_shrink(im), hoops):
                    s.finds[i] = [b for b in s.finds[i] if b[5] != RIM] + [rim]
        if i % 5 == 0 or (near and i % 5 == 2):
            s.people.append((i, [e for p in models.players(im) if (e := _describe(im, p, crops))]))
    only_real_rims(s.finds, court_rims)
    if not _rims(s.finds):
        add_court_rims(s.finds, court_rims)
    s.reads = models.read_numbers(crops)
    return s


def who(s: Seen) -> dict:
    """The shooter in white and the one in dark, whichever team shot: when he let go, and votes per number."""
    out: dict = {"white": None, "dark": None}
    rim_at = _rims(s.finds)
    if not rim_at:
        return out
    balls = {f: [b for b in bs if b[5] == BALL and b[4] > 0.1] for f, bs in sorted(s.finds.items())}
    got = _arrival(balls, rim_at, s.at)
    if not got:
        return out
    path = _path_back(balls, rim_at, *got)
    out["make"] = round(s.start + got[0] / FPS, 2)
    tracks = _tracks(s.people)
    for color in ("white", "dark"):
        out[color] = name_shooter(got[0], path, tracks, color == "white", s.reads, s.start)
    return out


def read_shot(models: Models, film: Path, t: float, hoops: list[dict] | Gym | None = None, court: Court | None = None) -> dict:
    seen = look(models, film, t, hoops, court)
    return place(film, seen.start, {"reader": READER, "t": t, **who(seen)}, court)
