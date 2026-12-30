"""Read who got the rebound, from the film.

The shot finder already knows which team ended up with the ball (misses.py). This follows the ball on from
the rim to the first player of that team who keeps it, and reads that player's number the same way as a
shooter's. Only a player in white is read: on the first film it was checked on, 17 of 18 were right in
white, and about half in dark jerseys.
"""
from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import numpy as np

from .picks import READER
from .scorers import BALL, FPS, RIM, Models, _describe, _middle, _tracks, _votes, film_frames

BEFORE, AFTER = 0.5, 4.0  # seconds of film around the moment the ball got to the hoop
BALL_EVERY, PLAYERS_EVERY = 2, 4  # frames
BLINK = 20  # frames the ball can be out of sight and still be the same ball
KEEPS = 30  # frames in which he has to have the ball in his hands enough to count as keeping it


def _camera(tracks: list[dict]) -> Callable[[int], np.ndarray]:
    """How far the camera has moved the picture since the start: what all players seem to move by together."""
    steps: dict[int, list] = {}
    for t in tracks:
        for f, g, a, b in zip(t["f"], t["f"][1:], t["e"], t["e"][1:]):
            if g - f == PLAYERS_EVERY:
                steps.setdefault(g, []).append(_middle(b) - _middle(a))
    at = sorted(steps)
    moved = np.cumsum([np.median(steps[f], 0) if len(steps[f]) > 2 else (0, 0) for f in at], 0) if at else np.zeros((0, 2))
    return lambda f: np.array([np.interp(f, [0, *at], [0, *moved[:, k]]) for k in (0, 1)])


def _path_on(finds: dict[int, list], tracks: list[dict], at: int, rim: list[float] | None) -> list[tuple[int, list]]:
    """The ball from the rim on: the likeliest chain of finds, allowing for the camera."""
    camera = _camera(tracks)
    if rim is None:
        for f in sorted(finds, key=lambda f: abs(f - at)):
            if seen := [b for b in finds[f] if b[5] == RIM and b[4] > 0.3]:
                b = max(seen, key=lambda b: b[4])
                rim, at_rim = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, b[2] - b[0]], f
                break
        else:
            return []
    else:
        at_rim = at
    hoop = np.array(rim[:2]) - camera(at_rim)
    balls = [(f, np.array([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]) - camera(f), b)
             for f, bs in sorted(finds.items()) for b in bs if b[5] == BALL and b[4] > 0.15 and f >= at - 8]
    if not balls:
        return []
    best, before = np.full(len(balls), -9.0), [-1] * len(balls)
    for i, (f, spot, b) in enumerate(balls):
        if f <= at + 14 and np.linalg.norm(spot - hoop) < 3.2 * rim[2]:
            best[i] = b[4]
        for j in range(i - 1, -1, -1):
            gap = f - balls[j][0]
            if gap > BLINK:
                break
            if gap <= 0 or best[j] <= -9:
                continue
            far = float(np.linalg.norm(spot - balls[j][1]))
            if far > 30 + 36 * gap:
                continue
            score = best[j] + b[4] - 0.22 - 0.03 * (gap - 2) - 0.35 * max(0.0, far / gap - 14) / 14
            if score > best[i]:
                best[i], before[i] = score, j
    i = int(np.argmax(best))
    if best[i] <= 0:
        return []
    path = []
    while i >= 0:
        path.append((balls[i][0], balls[i][2]))
        i = before[i]
    return path[::-1]


def _in_hands(path: list[tuple[int, list]], t: dict) -> dict[int, float]:
    """The frames where the ball is in this player's hands or against the body, and how surely."""
    held = {}
    for f, b in path:
        x, y, size = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, max(b[2] - b[0], b[3] - b[1], 14)
        j = int(np.argmin([abs(g - f) for g in t["f"]]))
        if abs(t["f"][j] - f) > 3:
            continue
        e = t["e"][j]
        x0, y0, x1, y1 = e["b"]
        w, h = x1 - x0, y1 - y0
        hands = min([float(np.hypot(p[0] - x, p[1] - y)) for p in e["k"] if p[2] > 0.25] or [999.0]) / size
        if hands < 1.7 or (x0 - 0.15 * w < x < x1 + 0.15 * w and y0 - 0.1 * h < y < y0 + 0.65 * h):
            held[f] = 2 - min(hands, 1.8)
    return held


def _first_to_keep(path: list[tuple[int, list]], tracks: list[dict], at: int) -> tuple[int, dict] | None:
    """The first player in white to keep the ball after it came off the rim, and from which frame."""
    got = []
    for i, t in enumerate(tracks):
        if t["w"] <= 0.5:
            continue
        held = {f: v for f, v in _in_hands(path, t).items() if f >= at + 6}
        for f in sorted(held):
            grip = sum(v for g, v in held.items() if f <= g < f + KEEPS)
            if grip >= 2.5:
                got.append((f, -grip, i))
                break
    if not got:
        return None
    f, _, i = min(got)
    return f, tracks[i]


def read_rebound(models: Models, film: Path, t: float, rim: list[float] | None = None) -> dict:
    """Votes per number for the player in white who got the ball. `rim` is the middle and width of the hoop
    in the picture at `t`, when the shot finder saw it."""
    start = max(0.0, t - BEFORE)
    at = round((t - start) * FPS)
    finds: dict[int, list] = {}
    people: list[tuple[int, list[dict]]] = []
    crops: list[np.ndarray] = []
    for i, im in enumerate(film_frames(film, start, t - start + AFTER)):
        if i % BALL_EVERY == 0:
            finds[i] = models.ball_and_rim(im)
        if i % PLAYERS_EVERY == 0:
            people.append((i, [e for p in models.players(im) if (e := _describe(im, p, crops))]))
    return {"reader": READER, "t": t, "votes": who(finds, people, models.read_numbers(crops), at, rim)}


def who(finds: dict[int, list], people: list[tuple[int, list[dict]]], reads: np.ndarray, at: int,
        rim: list[float] | None) -> dict[str, float]:
    tracks = _tracks(people)
    got = _first_to_keep(_path_on(finds, tracks, at, rim), tracks, at)
    return _votes(got[1], got[0] + 15, reads) if got else {}
