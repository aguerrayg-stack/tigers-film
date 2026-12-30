"""Where the hoop is, from the gym around it.

The model often can't see a rim: a white net on a pale wall, a camera that zooms and pans. The walls,
banners and signs behind a hoop never move, though. So this learns a few pictures of each hoop where the
rim is certain, and finds any other picture's place in them by the details they share. That gives the rim,
even while a player or the ball covers it, and which of the two hoops it is.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from itertools import combinations
from pathlib import Path
from typing import Iterable

import cv2
import numpy as np

HALF = 0.5  # pictures are compared at half size
TOP = 580  # players and the score graphic are below this line
ENOUGH = 10  # details two pictures must share to be the same place
SURE = 20  # and to say so without a second opinion
RIM = 1
MOST = 60  # pictures compared with each other while learning
KEEP = 3  # pictures kept of each hoop


@dataclass
class View:
    """The details of one picture."""
    at: np.ndarray
    what: np.ndarray | None


@dataclass
class Known:
    """A picture in which the rim is certain."""
    t: float
    box: list[float]
    hoop: str
    view: View


def look(im: np.ndarray) -> View:
    small = cv2.resize(cv2.cvtColor(im[:TOP], cv2.COLOR_BGR2GRAY), None, fx=HALF, fy=HALF, interpolation=cv2.INTER_AREA)
    keys, what = cv2.SIFT_create(600, contrastThreshold=0.03).detectAndCompute(small, None)
    return View(np.float32([k.pt for k in keys]).reshape(-1, 2) / HALF, what)


def place(a: View, b: View) -> tuple[int, np.ndarray] | None:
    """How picture `a` moves onto picture `b` (turned, zoomed and shifted), and how many details agree."""
    if a.what is None or b.what is None or len(a.what) < ENOUGH or len(b.what) < ENOUGH:
        return None
    pairs = [p[0] for p in cv2.BFMatcher().knnMatch(a.what, b.what, k=2) if len(p) == 2 and p[0].distance < 0.75 * p[1].distance]
    if len(pairs) < ENOUGH:
        return None
    p, q = a.at[[m.queryIdx for m in pairs]], b.at[[m.trainIdx for m in pairs]]
    # A logo laid over the film stays put while the gym moves, so what moved goes first
    went = np.abs(p - q).max(1) > 3
    return (_fit(p[went], q[went]) if went.sum() < len(went) else None) or _fit(p, q)


def _fit(p: np.ndarray, q: np.ndarray) -> tuple[int, np.ndarray] | None:
    if len(p) < ENOUGH:
        return None
    move, agree = cv2.estimateAffinePartial2D(p, q, ransacReprojThreshold=6)
    if move is None:
        return None
    on = p[agree[:, 0] == 1]
    zoom = float(np.hypot(move[0, 0], move[1, 0]))
    # Details close together are one sign, which can hang in two places
    if len(on) < ENOUGH or not 0.55 < zoom < 1.8 or np.ptp(on[:, 0]) < 120:
        return None
    return len(on), move


def moved(box: list[float], move: np.ndarray) -> list[float]:
    """A box after `move`, still upright."""
    zoom = float(np.hypot(move[0, 0], move[1, 0]))
    x, y = move @ np.array([(box[0] + box[2]) / 2, box[1], 1.0])
    w, h = (box[2] - box[0]) * zoom, (box[3] - box[1]) * zoom
    return [float(x - w / 2), float(y), float(x + w / 2), float(y + h)]


def same(a: list[float], b: list[float]) -> bool:
    w = max(a[2] - a[0], b[2] - b[0])
    return abs(a[0] + a[2] - b[0] - b[2]) / 2 < 0.4 * w and abs(a[1] - b[1]) < 0.4 * w


@dataclass
class Gym:
    known: list[Known] = field(default_factory=list)

    def find(self, im: np.ndarray) -> tuple[list[float], str] | None:
        """The rim, as a find like the model's, and which hoop it is. The rim can be outside the picture."""
        now, best = look(im), None
        for k in self.known:
            if (got := place(k.view, now)) and (best is None or got[0] > best[0]):
                best = (*got, k)
                if got[0] > 80:
                    break
        if not best:
            return None
        n, move, k = best
        # How sure: not a chance like the model's, but on the same scale
        return [*(round(v, 1) for v in moved(k.box, move)), round(min(0.99, 0.5 + n / 100), 2), RIM], k.hoop

    def rim(self, im: np.ndarray) -> list[float] | None:
        """The rim when it is in the picture."""
        got = self.find(im)
        return got[0] if got and in_picture(got[0]) else None

    def save(self, path: Path) -> None:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps([{"t": k.t, "box": k.box, "hoop": k.hoop} for k in self.known]))
        os.replace(tmp, path)

    @classmethod
    def load(cls, path: Path, still) -> Gym:
        """`still(t)` gives the film's picture at `t`."""
        out = cls()
        for k in json.loads(path.read_text()):
            if (im := still(k["t"])) is not None:
                out.known.append(Known(k["t"], k["box"], k["hoop"], look(im)))
        return out


def in_picture(rim: list[float]) -> bool:
    return -20 < (rim[0] + rim[2]) / 2 < 1940 and 0 < rim[1] < 700


def learn(stills: Iterable[tuple[float, View, list[list[float]]]]) -> Gym:
    """Learn the hoops from pictures with the model's finds of a rim in them, faint ones too. One find
    proves nothing, but a rim is found again and again in the same place on the same wall."""
    stills = [s for s in stills if s[2]]
    stills = sorted(stills, key=lambda s: -max(b[4] for b in s[2]))[:MOST]
    links: dict[tuple[int, int], np.ndarray] = {}
    for i, j in combinations(range(len(stills)), 2):
        got = place(stills[i][1], stills[j][1])
        if got and got[0] >= SURE:
            links[i, j], links[j, i] = got[1], cv2.invertAffineTransform(got[1])

    def backers(i: int, box: list[float]) -> list[tuple[int, float]]:
        """The other pictures with a rim in the same place, and how sure the model was of it."""
        return [(j, max(c)) for j in range(len(stills)) if (i, j) in links
                and (c := [b[4] for b in stills[j][2] if same(moved(box, links[i, j]), b)])]

    found = []
    for i, (t, _, rims) in enumerate(stills):
        for b in rims:
            also = backers(i, b)
            if len({round(stills[j][0] / 10) for j, _ in also} - {round(t / 10)}) >= 2:
                found.append((b[4] + sum(c for _, c in also), i, b, also))
    hoops: list[tuple] = []
    for new in sorted(found, key=lambda h: -h[0]):
        # The two hoops are never in one picture, so anything seen beside a hoop is a poster, or that hoop again
        if len(hoops) < 2 and not any(_beside(old, new, links) or _beside(new, old, links) for old in hoops):
            hoops.append(new)
    out = Gym()
    for name, (_, i, b, also) in zip("LR", hoops):
        mine = [Known(stills[i][0], [float(v) for v in b[:4]], name, stills[i][1])]
        for j, _ in sorted(also, key=lambda x: -x[1]):
            # Another picture only helps where the ones kept don't reach
            if len(mine) < KEEP and all((got := place(k.view, stills[j][1])) is None or got[0] < 45 for k in mine):
                mine.append(Known(stills[j][0], moved(b, links[i, j]), name, stills[j][1]))
        out.known += mine
    return out


def _beside(a: tuple, b: tuple, links: dict) -> bool:
    """Whether hoop `a` is in the pictures that show `b`, more than a wrong match now and then explains."""
    _, i, box, also = a
    there = {b[1], *(j for j, _ in b[3])}
    if len(there & {i, *(j for j, _ in also)}) > 0.2 * len(there):
        return True
    beside = sum((i, j) in links and in_picture(moved(box, links[i, j])) for j in there)
    return beside > 0.2 * len(there)
