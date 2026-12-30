"""Watch a whole film for shots: where the ball and the rim are in every frame, and what the game clock shows.

This is the slow part of finding missed shots, about as long as the film itself, so it runs as its own
process (`python -m tigers_engine.shots job.json`) a half minute of film at a time. Each piece is saved as
it finishes, so a restart carries on where it stopped. misses.py turns what it saw into missed shots.

The rim is found once in the whole picture. From then on only the part of the picture around it is
searched, at full size, which is both faster and better at seeing the ball.
"""
from __future__ import annotations

import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

import cv2
import numpy as np
import onnxruntime as ort

from . import graphic, gym as gyms
from .scoreboard import LAYOUTS, Layout, read_digit, segment_levels
from .scorers import (FPS, HOOP_EVERY, HOOP_RED, HOOP_TOP, MODELS, _red, _rim_finds, _shrink, film_frames, learn_hoops,
                      match_hoop)

BALL, RIM = 0, 1
AROUND = 640  # size of the picture around the rim
WIDE = (736, 1280)  # the whole picture, shrunk, to find the rim
RIM_TOP = 700  # a rim is never lower in the picture than this
CLOCK_EVERY = FPS // 2
GYM_EVERY = 15  # look which hoop this is, and whether the rim is where it should be
CLOCK_LOOKS = 4  # LED digits flicker, so the clock is the brightest of this many frames in a row


class Finder:
    """The ball and rim model at the two sizes it is used in."""

    def __init__(self, threads: int = 1):
        self.near, self.wide = self._load(AROUND, AROUND, threads), self._load(*WIDE, threads)

    @staticmethod
    def _load(height: int, width: int, threads: int) -> ort.InferenceSession:
        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        opts.intra_op_num_threads = threads
        for name, size in (("batch", 1), ("height", height), ("width", width)):
            opts.add_free_dimension_override_by_name(name, size)
        return ort.InferenceSession(str(MODELS / "rim.onnx"), opts, providers=["CPUExecutionProvider"])

    def around(self, im: np.ndarray, x: int, y: int) -> list[list[float]]:
        return _boxes(self.near, im[y:y + AROUND, x:x + AROUND], x, y)

    def whole(self, im: np.ndarray) -> list[list[float]]:
        small = cv2.copyMakeBorder(cv2.resize(im, (1280, 720)), 8, 8, 0, 0, cv2.BORDER_CONSTANT, value=(114, 114, 114))
        return _boxes(self.wide, small, 0, -12, 1.5)

    def find_rim(self, im: np.ndarray, seen: list[list[float]]) -> list[float] | None:
        """The rim, given what the shrunken picture showed. A far hoop can be faint there, so look
        again at full size around the faint ones, or across the top of the picture."""
        faint = sorted((b for b in seen if b[5] == RIM and b[4] > 0.1 and b[1] < RIM_TOP), key=lambda b: -b[4])[:3]
        if faint and faint[0][4] > 0.6:
            return faint[0]
        best = None
        for cx, cy in [((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) for b in faint] or [(320, 330), (960, 330), (1600, 330)]:
            for b in self.around(im, *_corner(cx, cy)):
                if b[5] == RIM and b[4] > 0.35 and b[1] < RIM_TOP and (best is None or b[4] > best[4]):
                    best = b
        return best


def _corner(cx: float, cy: float) -> tuple[int, int]:
    """Top left of the picture around a rim, with more room below it than above."""
    return int(min(max(cx - 320, 0), 1920 - AROUND)), int(min(max(cy - 300, 0), 1080 - AROUND))


def _boxes(net: ort.InferenceSession, im: np.ndarray, dx: float, dy: float, scale: float = 1.0) -> list[list[float]]:
    """[x0, y0, x1, y1, confidence, BALL or RIM] in the whole picture for each find."""
    x = np.ascontiguousarray(im[..., ::-1].transpose(2, 0, 1)[None]).astype(np.float32) / 255
    out = net.run(None, {net.get_inputs()[0].name: x})[0][0]
    keep = np.flatnonzero(out[4:].max(0) > 0.1)
    p = out[:, keep].T
    kind, conf = p[:, 4:].argmax(1), p[:, 4:].max(1)
    h, w = im.shape[:2]
    b = np.stack([(p[:, 0] - p[:, 2] / 2).clip(0, w), (p[:, 1] - p[:, 3] / 2).clip(0, h),
                  (p[:, 0] + p[:, 2] / 2).clip(0, w), (p[:, 1] + p[:, 3] / 2).clip(0, h)], 1)
    area = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
    found = []
    for k in (BALL, RIM):
        j = np.flatnonzero(kind == k)
        j = j[np.argsort(-conf[j])]
        while len(j):
            a, rest = j[0], j[1:]
            found.append([round(float(b[a, 0]) * scale + dx, 1), round(float(b[a, 1]) * scale + dy, 1),
                          round(float(b[a, 2]) * scale + dx, 1), round(float(b[a, 3]) * scale + dy, 1),
                          round(float(conf[a]), 2), k])
            if not len(rest):
                break
            both = ((np.minimum(b[a, 2], b[rest, 2]) - np.maximum(b[a, 0], b[rest, 0])).clip(0)
                    * (np.minimum(b[a, 3], b[rest, 3]) - np.maximum(b[a, 1], b[rest, 1])).clip(0))
            j = rest[both / (area[a] + area[rest] - both + 1e-9) <= 0.7]
    return found


# ---------- the game clock ----------

class Clock:
    """What the clock shows twice a second, and whether it changed in the last second.

    Whether it changed is judged from the picture, not the digits read off it, so it also works
    while a board fades in or out and for a digit that can't be read."""

    def __init__(self, layout: Layout | None = None, shown: graphic.Graphic | None = None):
        self.layout, self.shown = layout, shown
        self.on = bool(shown or (layout and layout.clock))
        self.peak: np.ndarray | None = None
        self.looks: list[np.ndarray | None] = []
        self.out: list[tuple[float, float | None, float | None]] = []  # film second, clock, likeness to a second ago
        self.samples = graphic._samples(shown.samples) if shown else ()

    def _crop(self, im: np.ndarray) -> np.ndarray:
        if self.shown and self.shown.place:
            x, y, w, h = self.shown.place
            return cv2.resize(im[y:y + h, x:x + w], self.shown.crop[2:], interpolation=cv2.INTER_CUBIC)[..., ::-1]
        x, y, w, h = (self.shown or self.layout).crop  # type: ignore[union-attr]
        return im[y:y + h, x:x + w, ::-1]

    def see(self, i: int, t: float, im: np.ndarray) -> None:
        n = i % CLOCK_EVERY
        if not self.on or n >= CLOCK_LOOKS:
            return
        crop = self._crop(im)
        self.peak = crop.copy() if n == 0 or self.peak is None else np.maximum(self.peak, crop)
        if n < CLOCK_LOOKS - 1:
            return
        if self.shown:
            clock: float | None = graphic.read_clock(crop, self.shown, self.samples)
            x0, x1, y0, y1 = self.shown.clock
        else:
            boxes = self.layout.clock  # type: ignore[union-attr]
            clock = read_led_clock(self.peak, self.layout)  # type: ignore[arg-type]
            x0, x1, y0, y1 = boxes[0][0] - 2, boxes[3][1] + 2, max(0, boxes[0][2] - 2), boxes[0][3] + 2
        self.looks.append(_shape(self.peak[y0:y1, x0:x1].max(2), 60 if self.shown else 100))
        before = self.looks[-3] if len(self.looks) > 2 else None
        now = self.looks[-1]
        like = None if before is None or now is None else round(float((before * now).sum()), 3)
        self.out.append((round(t, 2), clock, like))


def _shape(im: np.ndarray, contrast: float) -> np.ndarray | None:
    """The picture without its brightness, or None when the clock is dark."""
    x = im.astype(np.float32)
    if np.percentile(x, 97) - np.median(x) < contrast:
        return None
    x -= x.mean()
    return x / np.linalg.norm(x)


def read_led_clock(img: np.ndarray, layout: Layout) -> float | None:
    """Seconds left on a gym's clock: 3:09, or 26.8 in the last minute."""
    only = Layout(home_tens=layout.clock[0], home_ones=layout.clock[1], away_tens=layout.clock[2],
                  away_ones=layout.clock[3], channel="max")
    d = [read_digit(v, layout) for v in segment_levels(img, only)[:4]]
    if None in d:
        return None
    a, b, c, e = (None if x == -2 else x for x in d)  # -2 is a dark digit
    if e is None:  # tenths
        return None if c is None else 10 * (a or 0) + (b or 0) + c / 10
    if b is None or c is None or c > 5:
        return None
    return 60 * (10 * (a or 0) + b) + 10 * c + e


# ---------- watching ----------

def spot_hoop(im: np.ndarray, hoops: list[dict], near: list[float] | None = None) -> list[float] | None:
    """A hoop the model can't see (a white net on a pale wall), found by its looks: anywhere in the
    picture, or `near` where it was a moment ago, which is much faster."""
    if near is None:
        return match_hoop(_shrink(im), hoops)
    cx, cy = (near[0] + near[2]) / 2, near[1]
    w = max(near[2] - near[0], 20)
    # A little more than a hoop's looks take up, so there is room for the camera's movement
    x0, x1 = int(max(0, cx - 5 * w - 60)), int(min(im.shape[1], cx + 5 * w + 60))
    y0, y1 = int(max(0, cy - 4 * w - 40)), int(min(HOOP_TOP, cy + 4 * w + 40))
    if y1 - y0 < 3 * w:
        return None
    rim = match_hoop(_shrink(im[y0:y1, x0:x1]), hoops)
    return rim and [rim[0] + x0, rim[1] + y0, rim[2] + x0, rim[3] + y0, *rim[4:]]


def learn_gym(film: Path, makes: list[float], keep: Path) -> gyms.Gym:
    """Pictures of both hoops from around the made baskets. They are kept in `keep`, so a restart calls the
    same hoop by the same name."""
    def still(t: float) -> np.ndarray | None:
        return next(film_frames(film, max(0.0, t), 0.05), None)

    if keep.exists():
        return gyms.Gym.load(keep, still)
    finder = Finder(threads=4)

    gym, seen = gyms.Gym(), []
    for around in ((-4, -2, 0.5, 2.5), (-5.5, -3, 1.5, 4)):  # more pictures when the first ones don't show both
        for t in makes[:: -(-len(makes) // 40)] if makes else []:
            for s in around:
                if (im := still(t + s)) is not None:
                    rims = [b for b in _rim_finds(finder, im) if b[1] > 12 and _red(im, b) >= HOOP_RED]
                    seen.append((max(0.0, t + s), gyms.look(im), rims))
        gym = gyms.learn(seen)
        if len({k.hoop for k in gym.known}) == 2:
            break
    gym.save(keep)
    return gym


def watch(finder: Finder, film: Path, start: float, dur: float, clock: Clock, hoops: list[dict] | None = None,
          gym: gyms.Gym | None = None) -> dict:
    """Ball and rim finds for a piece of film: {"t0", "n" frames, "f": [frame, finds], "clock", "matched", "hoop"}.
    `matched` counts the frames where only a hoop's looks or the gym around it gave it away, and `hoop` is
    [frame, "L" or "R"] where the gym told which hoop it was."""
    out, rim, lost, n, matched, sides = [], None, 99, 0, 0, []
    for im in film_frames(film, start, dur):
        clock.see(n, start + n / FPS, im)
        place, asked = None, False
        if gym and gym.known and n % GYM_EVERY == 0:
            place, asked = gym.find(im), True
            if place:
                sides.append([n, place[1]])
                there = place[0] if gyms.in_picture(place[0]) else None
                if there is None or (rim is not None and not gyms.same(there, rim) and abs(there[0] - rim[0]) > 150):
                    rim, lost = there, 0 if there else 99  # what it followed was no hoop, or the hoop is gone
        if (rim is None or lost > 5) and n % 10 == 0:
            seen = finder.whole(im)
            rim = None
            if gym and gym.known and (place or (not asked and (place := gym.find(im)))):
                rim = place[0] if gyms.in_picture(place[0]) else None
            else:
                rim = finder.find_rim(im, seen) or (spot_hoop(im, hoops) if hoops else None)
            if rim is not None and rim not in seen:
                matched += 1
                seen = [b for b in seen if b[5] != RIM] + [rim]
            elif place and rim is None:
                seen = [b for b in seen if b[5] != RIM]
            out.append([n, seen])
            lost = 0 if rim else lost
        if rim is not None:
            cx, cy = (rim[0] + rim[2]) / 2, (rim[1] + rim[3]) / 2
            seen = finder.around(im, *_corner(cx, cy))
            rims = [b for b in seen if b[5] == RIM and b[4] > 0.3 and abs((b[0] + b[2]) / 2 - cx) < 200]
            if not rims and n % HOOP_EVERY == 0:
                hoop = None
                if gym and gym.known:
                    hoop = place[0] if place else None if asked else gym.rim(im)
                    hoop = hoop if hoop and gyms.in_picture(hoop) else None
                elif hoops:
                    hoop = spot_hoop(im, hoops, rim)
                if hoop:
                    seen, rims = [b for b in seen if b[5] != RIM] + [hoop], [hoop]
                    matched += 1
            if rims:
                rim, lost = max(rims, key=lambda b: b[4]), 0
            else:
                lost += 1
            out.append([n, seen])
        n += 1
    return {"t0": start, "n": n, "f": out, "clock": clock.out, "matched": matched, "hoop": sides}


def pick_layout(film: Path, at: list[float]) -> Layout | None:
    """The gym's scoreboard in this film: the one whose clock reads best in a few looks."""
    ims = [found[0] for t in at if (found := list(film_frames(film, t, 0.1)))]
    best, most = None, 0
    for layout in LAYOUTS.values():
        x, y, w, h = layout.crop
        reads = [read_led_clock(im[y:y + h, x:x + w, ::-1], layout) for im in ims]
        good = sum(r is not None and r <= 8 * 60 for r in reads)
        if good > most:
            best, most = layout, good
    return best if most >= max(3, len(ims) // 4) else None


def workers() -> int:
    """Pieces to watch at once. Leaves some of the Mac free for the coach."""
    return max(1, min(6, (os.cpu_count() or 2) - 2))


def main(argv: list[str], log: Callable[[str], None] = lambda s: print(s, flush=True)) -> None:
    job = json.loads(Path(argv[0]).read_text())
    film = Path(job["film"])
    todo = [p for p in job["pieces"] if not Path(p["out"]).exists()]
    if not todo:
        return
    shown = graphic.find_graphic(film, job.get("duration"))
    layout = None if shown else Layout.from_json(job["scoreboard"]) if job.get("scoreboard") else pick_layout(film, job["looks"])
    log(f"game clock: {'score graphic' if shown else 'scoreboard' if layout and layout.clock else 'not readable'}")
    n = workers()
    finders = [Finder() for _ in range(n)]
    makes = job.get("makes") or job["looks"]
    gym = learn_gym(film, makes, Path(job["gym"])) if job.get("gym") else gyms.Gym()
    known = [k.hoop for k in gym.known]
    log(f"learned the gym around {len(set(known))} hoops from {len(known)} pictures")
    if len(set(known)) < 2:  # one hoop alone would hide the other
        gym = gyms.Gym()
    hoops = [] if gym.known else learn_hoops(film, makes)
    if hoops:
        log(f"learned {len(hoops)} looks at the hoops")

    def run(p: dict) -> None:
        t0, finder = time.time(), finders.pop()
        try:
            seen = watch(finder, film, float(p["start"]), float(p["dur"]), Clock(layout, shown), hoops, gym)
            out = Path(p["out"])
            tmp = out.with_suffix(".tmp")
            tmp.write_text(json.dumps(seen))
            os.replace(tmp, out)
            log(f"watched {p['dur']} s from {p['start']} in {time.time() - t0:.0f} s")
        finally:
            finders.append(finder)

    with ThreadPoolExecutor(n) as pool:
        for r in [pool.submit(run, p) for p in todo]:
            r.result()


if __name__ == "__main__":
    os.nice(10)
    cv2.setNumThreads(1)
    main(sys.argv[1:])
