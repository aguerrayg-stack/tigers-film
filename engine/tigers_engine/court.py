"""Find where on the court a shot was taken from.

Nobody has to mark anything. Frames that look at the same end of the gym are laid on top of each other and
the middle value of each pixel is kept, so the players disappear and a clean picture of the floor is left.
Then thousands of made-up cameras that would put the rim where the rim is are tried, and the one whose court
lines fall on lines in the picture wins. After that, any frame that matches the clean picture can be
measured in feet.

Feet are as in the web app (web/src/lib/shots.ts): the rim is 0, 0; x runs to the right as you face the
basket; y runs away from the basket, with the baseline at -5.25.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

THREE_R, LANE, FT_LINE, BASELINE, SIDE = 19.75, 6.0, 13.75, -5.25, 25.0
W, H = 1920, 1080
FAR = 14.0  # pixels (of 960 wide): a court line this far from any line in the picture is just missing
FITS = 3.0  # the right court scored 0.5 to 2.3 in five gyms, a wrong one 4.6 or more
FITS_SURE = 4.3  # and this will do when the people in the picture also stand on it
ON_IT = 0.6  # share of people on the court with the right basket, less when the crowd is in view; a side basket gave 0.2 to 0.35
RIM_HUNCH = 0.08  # a faint rim is worth a try: a gym can have side baskets the model sees better than the real one
MATCHES = 40  # points two pictures must share to be the same view
TURNS = 8


# ---------- the court's lines ----------

def _lines() -> tuple[np.ndarray, np.ndarray]:
    """Points along the painted lines of one end (x, y, how much each counts), and which way the line runs there."""
    pts: list[tuple[float, float, float]] = []
    way: list[tuple[float, float]] = []

    def line(ax: float, ay: float, bx: float, by: float, counts: float = 1.0) -> None:
        long = math.hypot(bx - ax, by - ay)
        for k in np.linspace(0, 1, int(long / 0.5) + 1):
            pts.append((ax + (bx - ax) * k, ay + (by - ay) * k, counts))
            way.append(((bx - ax) / long, (by - ay) / long))

    def arc(r: float, cy: float, n: int) -> None:
        for a in np.linspace(-math.pi / 2, math.pi / 2, n):
            pts.append((r * math.sin(a), cy + r * math.cos(a), 1.0))
            way.append((math.cos(a), -math.sin(a)))

    line(-LANE, BASELINE, -LANE, FT_LINE)
    line(LANE, BASELINE, LANE, FT_LINE)
    line(-LANE, FT_LINE, LANE, FT_LINE)
    line(-SIDE, BASELINE, SIDE, BASELINE)
    line(-THREE_R, BASELINE, -THREE_R, 0)
    line(THREE_R, BASELINE, THREE_R, 0)
    # The benches hide a sideline, and how far it runs depends on the gym
    line(-SIDE, BASELINE, -SIDE, 30, 0.4)
    line(SIDE, BASELINE, SIDE, 30, 0.4)
    arc(THREE_R, 0, 130)
    arc(6, FT_LINE, 40)
    return np.array(pts), np.array(way)


LINES, WAY = _lines()


# ---------- how well a court fits a picture ----------

def _line_map(floor: np.ndarray) -> np.ndarray:
    """For each direction a line can run, how far every pixel is from an edge that runs that way."""
    lab = cv2.cvtColor(cv2.resize(floor, (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2LAB)
    lab = cv2.GaussianBlur(lab.astype(np.float32), (0, 0), 1.2)
    gx, gy = cv2.Sobel(lab, cv2.CV_32F, 1, 0), cv2.Sobel(lab, cv2.CV_32F, 0, 1)
    top = np.hypot(gx, gy).argmax(2)[..., None]
    gx, gy = np.take_along_axis(gx, top, 2)[..., 0], np.take_along_axis(gy, top, 2)[..., 0]
    edge = cv2.Canny((gx / 8).astype(np.int16), (gy / 8).astype(np.int16), 4, 9) > 0
    runs = np.degrees(np.arctan2(gx, -gy)) % 180
    out = []
    for b in range(TURNS):
        off = np.abs((runs - b * 180 / TURNS + 90) % 180 - 90)
        here = (edge & (off < 180 / TURNS * 0.9)).astype(np.uint8)
        out.append(np.minimum(cv2.distanceTransform(1 - here, cv2.DIST_L2, 3), FAR))
    return np.array(out)


def _score(courts: np.ndarray, near: np.ndarray, step: int = 1) -> np.ndarray:
    """How far, on average, each court's lines are from lines in the picture. Each court turns feet into pixels."""
    courts = courts / (courts[:, 2, 1] * 5 + courts[:, 2, 2])[:, None, None] * 100
    p, way = LINES[::step], WAY[::step]
    one = np.ones(len(p))
    a = np.einsum("nij,kj->nki", courts, np.column_stack([p[:, :2], one]))
    b = np.einsum("nij,kj->nki", courts, np.column_stack([p[:, :2] + way * 0.1, one]))
    front = a[..., 2] > 15  # in front of the camera
    a = a[..., :2] / np.where(front, a[..., 2], 1)[..., None]
    b = b[..., :2] / np.where(b[..., 2] > 15, b[..., 2], 1)[..., None]
    d = b - a
    turn = np.round((np.degrees(np.arctan2(d[..., 1], d[..., 0])) % 180) / (180 / TURNS)).astype(int) % TURNS
    x, y = np.nan_to_num(a[..., 0] / 2, posinf=-1, neginf=-1), np.nan_to_num(a[..., 1] / 2, posinf=-1, neginf=-1)
    # The scoreboard is often drawn over the bottom left corner
    shows = front & (x >= 0) & (x < W // 2 - 1) & (y >= 0) & (y < H // 2 - 1) & ~((x < 175) & (y > 430))
    miss = near[turn, np.clip(y, 0, H // 2 - 1).astype(int), np.clip(x, 0, W // 2 - 1).astype(int)]
    counts = p[:, 2] * shows
    n, whole = counts.sum(1), p[:, 2].sum()
    main = p[:, 2] > 0.5
    tall = a[:, main, 1].max(1) - a[:, main, 1].min(1)
    whole_ahead = front[:, main].all(1)  # a court folded through the camera puts every line on one spot
    out = np.where(n > 0.45 * whole, (miss * counts).sum(1) / np.maximum(n, 1), FAR)
    # Too much of it out of the picture, or seen edge-on so it is all one line
    return out + 4 * np.maximum(0, 0.6 - n / whole) + np.where((tall < 260) | ~whole_ahead, FAR, 0)


# ---------- finding it ----------

def _cameras(rng: np.random.Generator, n: int, rim: tuple[float, float, float], side: int) -> np.ndarray:
    """Made-up cameras up in the stands on the near side: where they are (x, y, height), zoom, lean."""
    at = np.column_stack([side * rng.uniform(28, 95, n), rng.uniform(22, 62, n), rng.uniform(6, 45, n)])
    zoom = np.linalg.norm(at - [0, 0, 10], axis=1) * rim[2] / 1.5 * rng.uniform(0.75, 1.25, n)
    return np.column_stack([at, zoom, rng.normal(0, 0.02, n)])


def _possible(c: np.ndarray, rim: tuple[float, float, float], side: int) -> np.ndarray:
    c = c.copy()
    c[:, 0] = side * np.clip(side * c[:, 0], 28, 95)
    c[:, 1] = np.clip(c[:, 1], 20, 64)
    c[:, 2] = np.clip(c[:, 2], 6, 45)
    zoom = np.linalg.norm(c[:, :3] - [0, 0, 10], axis=1) * rim[2] / 1.5  # a rim is 1.5 ft wide
    c[:, 3] = np.clip(c[:, 3], 0.72 * zoom, 1.3 * zoom)
    c[:, 4] = np.clip(c[:, 4], -0.06, 0.06)
    return c


def _courts(cams: np.ndarray, rim: tuple[float, float, float]) -> np.ndarray:
    """What each camera sees of the floor (feet to pixels), once it is pointed so the rim is where the rim is."""
    n = len(cams)
    at = cams[:, :3] * [-1, 1, 1]  # x to the right with y away from the basket is a mirror image of the real world
    zoom, lean = cams[:, 3], cams[:, 4]
    to_rim = np.array([0, 0, 10.0]) - at
    to_rim /= np.linalg.norm(to_rim, axis=1)[:, None]
    ray = np.column_stack([(rim[0] - W / 2) / zoom, (rim[1] - H / 2) / zoom, np.ones(n)])
    ray /= np.linalg.norm(ray, axis=1)[:, None]
    c, s = np.cos(lean), np.sin(lean)
    ray = np.column_stack([c * ray[:, 0] + s * ray[:, 1], -s * ray[:, 0] + c * ray[:, 1], ray[:, 2]])
    down = (np.arcsin(np.clip(-to_rim[:, 2] / np.hypot(ray[:, 1], ray[:, 2]), -1, 1)) - np.arctan2(ray[:, 1], ray[:, 2]))
    ahead = -ray[:, 1] * np.sin(down) + ray[:, 2] * np.cos(down)
    pan = np.arctan2(to_rim[:, 1], to_rim[:, 0]) - np.arctan2(ahead, ray[:, 0])
    zero, up = np.zeros(n), np.array([0, 0, 1.0])
    right = np.column_stack([np.cos(pan), np.sin(pan), zero])
    level = np.column_stack([-np.sin(pan), np.cos(pan), zero])
    z = level * np.cos(down)[:, None] - up * np.sin(down)[:, None]
    y = -up * np.cos(down)[:, None] - level * np.sin(down)[:, None]
    turn = np.stack([right * c[:, None] - y * s[:, None], right * s[:, None] + y * c[:, None], z], 1)
    move = -np.einsum("nij,nj->ni", turn, at)
    floor = np.stack([-turn[:, :, 0], turn[:, :, 1], move], 2)
    lens = np.zeros((n, 3, 3))
    lens[:, 0, 0] = lens[:, 1, 1] = zoom
    lens[:, 0, 2], lens[:, 1, 2], lens[:, 2, 2] = W / 2, H / 2, 1
    return lens @ floor


def _search(near: np.ndarray, rim: tuple[float, float, float], side: int, n: int = 40000) -> tuple[float, np.ndarray]:
    rng = np.random.default_rng(0)
    cams = _cameras(rng, n, rim, side)
    s = np.concatenate([_score(_courts(cams[i:i + 2000], rim), near, 5) for i in range(0, n, 2000)])
    best = cams[np.argsort(s)[:40]]
    for it in range(12):
        less = 0.72 ** it
        tries = np.repeat(best, 40, 0)
        shake = rng.normal(size=tries.shape)
        tries[:, [0, 1, 2, 4]] += shake[:, [0, 1, 2, 4]] * [6, 4, 3, 0.01] * less
        tries[:, 3] *= np.exp(shake[:, 3] * 0.15 * less)
        tries = _possible(np.vstack([best, tries]), rim, side)
        s = np.concatenate([_score(_courts(tries[i:i + 1000], rim), near, 3 if it < 6 else 2) for i in range(0, len(tries), 1000)])
        best = tries[np.argsort(s)[:40]]
    return min((_snap(c, near) for c in _courts(best[:40:8], rim)), key=lambda f: f[0])


def _snap(court: np.ndarray, near: np.ndarray) -> tuple[float, np.ndarray]:
    """Slide the lane's corners a little until the lines sit on the lines. No lens is as simple as a made-up camera."""
    corners = np.float32([(-LANE, BASELINE), (LANE, BASELINE), (-LANE, FT_LINE), (LANE, FT_LINE)])
    now = cv2.perspectiveTransform(corners[None], court)[0].astype(float)
    start, best = now.copy(), float(_score(court[None], near)[0])
    rng, far = np.random.default_rng(1), 6.0
    for _ in range(40):
        tries = now + rng.normal(size=(250, 4, 2)) * far
        tries = tries[np.abs(tries - start).max((1, 2)) < 45]  # a little: the camera already put it nearly right
        if not len(tries):
            break
        s = _score(np.array([cv2.getPerspectiveTransform(corners, np.float32(t)) for t in tries]), near)
        k = int(s.argmin())
        if s[k] < best:
            best, now = float(s[k]), tries[k]
        else:
            far *= 0.8
    return best, cv2.getPerspectiveTransform(corners, np.float32(now))


# ---------- pictures of the same place ----------

def _painted_on(ims: list[np.ndarray]) -> np.ndarray:
    """What never moves while the camera does: a stream's logo and score, black bars. (Half size, 255 = leave out.)"""
    small = np.stack([cv2.GaussianBlur(cv2.cvtColor(cv2.resize(i, (W // 2, H // 2)), cv2.COLOR_BGR2GRAY), (0, 0), 1.5) for i in ims])
    still = np.abs(small.astype(np.int16) - np.median(small, axis=0).astype(np.int16))
    still = (np.percentile(still, 80, axis=0) < 9).astype(np.uint8)
    still = cv2.morphologyEx(still, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    if still.mean() > 0.3:  # the camera hardly moves in these
        return np.zeros_like(still)
    return cv2.dilate(still, np.ones((31, 31), np.uint8)) * 255


def _marks(im: np.ndarray, skip: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray | None]:
    """Spots in a picture that can be found again in another one, leaving out the scoreboard and the benches."""
    small = cv2.cvtColor(cv2.resize(im, (W // 2, H // 2)), cv2.COLOR_BGR2GRAY)
    use = np.full(small.shape, 255, np.uint8)
    use[425:, :190] = 0
    use[455:] = 0
    if skip is not None:
        use[skip > 0] = 0
    pts, looks = cv2.SIFT_create(2500).detectAndCompute(small, use)
    return np.float32([p.pt for p in pts]).reshape(-1, 2) * 2, looks


def _same_place(a: tuple, b: tuple) -> tuple[int, np.ndarray | None]:
    """How many spots picture a shares with b, and how to move a's pixels onto b's."""
    if a[1] is None or b[1] is None or len(b[0]) < 12:
        return 0, None
    pairs = [m[0] for m in cv2.BFMatcher().knnMatch(a[1], b[1], k=2) if len(m) == 2 and m[0].distance < 0.75 * m[1].distance]
    if len(pairs) < 12:
        return 0, None
    move, ok = cv2.findHomography(a[0][[m.queryIdx for m in pairs]], b[0][[m.trainIdx for m in pairs]], cv2.RANSAC, 4.0)
    return (0, None) if move is None else (int(ok.sum()), move)


def _empty_floor(ims: list[np.ndarray], moves: list[np.ndarray]) -> np.ndarray:
    """The middle value of every pixel over frames of the same place, so whoever walks through is gone."""
    ims, moves = ims[:13], moves[:13]
    laid = np.stack([cv2.warpPerspective(i, m, (W, H)) for i, m in zip(ims, moves)])
    there = np.stack([cv2.warpPerspective(np.full((H, W), 255, np.uint8), m, (W, H)) > 250 for m in moves])
    out = np.zeros((H, W, 3), np.uint8)
    for y in range(0, H, 60):
        part = np.where(there[:, y:y + 60, :, None], laid[:, y:y + 60].astype(np.float32), np.nan)
        part[0][~there[:, y:y + 60].any(0)] = 0
        out[y:y + 60] = np.nanmedian(part, axis=0).astype(np.uint8)
    return out


@dataclass
class End:
    """One end of the court as one picture shows it."""
    marks: tuple
    feet: np.ndarray  # turns that picture's pixels into feet
    rim: tuple[float, float, float]  # its middle and width in that picture
    fit: float


class Court:
    def __init__(self, ends: list[End], skip: np.ndarray | None = None):
        self.ends, self.skip = ends, skip

    def _find(self, im: np.ndarray) -> tuple[End, np.ndarray] | None:
        marks, best = _marks(im, self.skip), (0, None, None)
        for e in self.ends:
            n, move = _same_place(marks, e.marks)
            if n > best[0]:
                best = n, move, e
        n, move, end = best
        return (end, move) if end is not None and n >= MATCHES else None

    def view(self, im: np.ndarray) -> np.ndarray | None:
        """How to turn this frame's pixels into feet, or None when it doesn't show an end we know."""
        found = self._find(im)
        return found[0].feet @ found[1] if found else None

    def rim(self, im: np.ndarray) -> list[float] | None:
        """Where the rim is in this frame [x0, y0, x1, y1], even when nobody could pick it out."""
        found = self._find(im)
        if not found:
            return None
        (x, y, w), back = found[0].rim, np.linalg.inv(found[1])
        a, b = cv2.perspectiveTransform(np.float32([[(x - w / 2, y), (x + w / 2, y)]]), back)[0]
        wide = float(b[0] - a[0])
        mid = float(a[1] + b[1]) / 2
        return [float(a[0]), mid - 0.4 * wide, float(b[0]), mid + 0.75 * wide] if wide > 8 else None


def feet_at(view: np.ndarray, x: float, y: float) -> tuple[float, float] | None:
    """Where on the court a pixel of the floor is, if it is on or near this end of it."""
    q = view @ np.array([x, y, 1.0])
    fx, fy = float(q[0] / q[2]), float(q[1] / q[2])
    return (round(fx, 1), round(fy, 1)) if abs(fx) <= SIDE + 4 and BASELINE - 7 <= fy <= 50 else None


def views_at(film_still: Callable[[int], np.ndarray | None], court: Court) -> Callable[[int], np.ndarray | None]:
    """The view of each frame, worked out once."""
    known: dict[int, np.ndarray | None] = {}

    def view(f: int) -> np.ndarray | None:
        if f not in known:
            im = film_still(f)
            known[f] = court.view(im) if im is not None else None
        return known[f]
    return view


def _on_court(feet: np.ndarray, court: np.ndarray) -> float:
    """The share of people standing on this end of the court, if `court` (feet to pixels) were right."""
    if len(feet) < 20:
        return 1.0
    at = cv2.perspectiveTransform(feet[None].astype(np.float32), np.linalg.inv(court))[0]
    return float(((np.abs(at[:, 0]) < SIDE + 1) & (at[:, 1] > BASELINE - 1) & (at[:, 1] < 42)).mean())


def learn_court(stills: list[np.ndarray], rims: Callable[[np.ndarray], list[list[float]]],
                log: Callable[[str], None] = lambda s: None,
                people: Callable[[np.ndarray], list[tuple[float, float]]] | None = None) -> Court:
    """Find the court from frames spread over the film. `rims` gives [x0, y0, x1, y1, confidence] of rims in a picture,
    `people` where each person stands in it."""
    if len(stills) < 3:
        return Court([])
    skip = _painted_on(stills)
    marks = [_marks(im, skip) for im in stills]
    hoops = [[r for r in rims(im) if r[4] > 0.4] for im in stills]
    left, ends = list(range(len(stills))), []
    for _ in range(8):
        # Start from a frame with a hoop in it: without one there is nothing to point the made-up cameras at
        seeds = [i for i in left if hoops[i]]
        if len(left) < 3 or not seeds:
            break
        seed = seeds[len(seeds) // 2]
        same = {i: _same_place(marks[i], marks[seed]) for i in left if i != seed}
        group = sorted((i for i, (n, _) in same.items() if n >= MATCHES), key=lambda i: -same[i][0])
        left = [i for i in left if i != seed and i not in group]
        if len(group) < 2:
            continue
        floor = _empty_floor([stills[i] for i in (seed, *group)], [np.eye(3), *(same[i][1] for i in group)])
        near, found = _line_map(floor), []
        seen = sorted((r for im in (floor, stills[seed]) for r in rims(im) if r[4] > RIM_HUNCH), key=lambda r: -r[4])
        spots: list[tuple[float, float, float]] = []
        for x0, y0, x1, y1, *_ in seen:
            wide, tall = x1 - x0, y1 - y0
            spot = ((x0 + x1) / 2, y0 + (0.35 if tall > 0.6 * wide else 0.5) * tall, wide)  # with its net, or without
            if all(abs(spot[0] - s[0]) > 30 or abs(spot[1] - s[1]) > 30 for s in spots):
                spots.append(spot)
        if not spots:
            continue
        for rim in spots[:4]:
            found += [(*_search(near, rim, side), rim) for side in (-1, 1)]
        # Many gyms have baskets along the sides too, and the lines alone can fit one of those by luck.
        # With the right basket, most of the people in the pictures stand on the court.
        stood = [cv2.perspectiveTransform(np.float32([where]), move)[0] for i, move in
                 ((seed, np.eye(3)), *((i, same[i][1]) for i in group[:12])) if people and (where := people(stills[i]))]
        feet = np.vstack(stood) if stood else np.zeros((0, 2))
        tried = sorted(((fit, _on_court(feet, court), court, rim) for fit, court, rim in found), key=lambda f: f[0])
        log(f"court: {len(group) + 1} frames of one end, {len(spots)} rims, fits " + ", ".join(f"{f[0]:.1f} ({f[1]:.0%} on it)" for f in tried))
        sure = [fit + 8 * max(0.0, ON_IT - on) for fit, on, *_ in tried]
        best = int(np.argmin(sure))
        rest = min(sure[:best] + sure[best + 1:])
        if sure[best] <= (FITS_SURE if len(feet) >= 60 else FITS) and rest >= 1.25 * sure[best]:
            fit, _, court, rim = tried[best]
            ends.append(End(_marks(floor, skip), np.linalg.inv(court), rim, fit))
    return Court(ends, skip)
