"""Read the score graphic a TV or web broadcast draws over the picture.

A film recorded off a stream has no picture of the gym's scoreboard, but its score graphic is
sharper: printed digits, always in the same spot. Each digit is compared with samples of that
broadcast's lettering. Add a broadcast by giving its spots here and its digits in `models/`.
"""
from __future__ import annotations

import logging
import subprocess
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from .scoreboard import Timeline, frames, timeline

log = logging.getLogger("tigers_engine")
Box = tuple[int, int, int, int]  # x0, x1, y0, y1 inside the crop


@dataclass(frozen=True)
class Graphic:
    """Where the graphic is, on 1920x1080 film."""
    crop: tuple[int, int, int, int]  # x, y, w, h
    away: Box     # broadcasts list the visitors first
    home: Box
    period: Box   # "1ST", "2ND": the digit is the tall one
    samples: str  # name of the files with the digits in the score and the clock (0 to 9) and in the period (1 to 4)
    # Seconds from the basket to the graphic changing: longest, usual, shortest
    lag: tuple[float, float, float]
    clock: Box    # the solid dark red box behind the game clock, used to find the graphic when it has moved
    fps: float = 2.0
    # Where the crop really is in this film, when it isn't at `crop`: a screen recording shifts and stretches it
    place: tuple[int, int, int, int] | None = None


GRAPHICS = {
    # RSLN streams of Valley games: visitors on top, home below, dark digits on light boxes, bottom right.
    "rsln": Graphic(crop=(1302, 902, 580, 110), away=(290, 388, 8, 50), home=(290, 388, 60, 101),
                    period=(440, 572, 66, 101), samples="rsln",
                    # Seen on 16 baskets of Lopez at Mission Veterans: 3.5 to 13 s, mostly 7 to 11. On 10 of
                    # Lopez at Brownsville Veterans: 2.5 to 8 s, mostly 3 to 5.
                    lag=(14.0, 7.0, 1.5), clock=(398, 576, 5, 58)),
}
SIZE = 20  # digits are compared at this height and width


def _samples(name: str) -> tuple[np.ndarray, ...]:
    """The digits of the score, the period and the clock, each in its own typeface."""
    out = []
    for part in ("digits", "period", "clock"):
        a = np.load(Path(__file__).parent / "models" / f"{name}_{part}.npy").astype(np.float32)
        a = a.reshape(len(a), -1)
        out.append(a / np.linalg.norm(a, axis=1, keepdims=True))
    return tuple(out)


def _glyphs(ink: np.ndarray, min_height: int) -> list[np.ndarray]:
    """Split a box into its characters, left to right. `ink` is 0 for paper and 255 for print."""
    on = ink > 150
    cols = np.flatnonzero(np.diff(np.concatenate([[0], on.any(0).astype(int), [0]])))
    out = []
    for a, b in zip(cols[::2], cols[1::2]):
        rows = np.flatnonzero(on[:, a:b].any(1))
        if rows[-1] + 1 - rows[0] >= min_height:
            out.append(ink[rows[0]:rows[-1] + 1, a:b])
    return out


def _digit(glyph: np.ndarray, samples: np.ndarray) -> int | None:
    import cv2
    h, w = glyph.shape
    if not 0.3 < w / h < 1:
        return None
    tw = min(SIZE, max(6, round(w * SIZE / h)))
    v = np.zeros((SIZE, SIZE), np.float32)
    x = (SIZE - tw) // 2
    v[:, x:x + tw] = cv2.resize(glyph, (tw, SIZE), interpolation=cv2.INTER_AREA)
    fit = samples @ v.ravel() / (np.linalg.norm(v) + 1e-6)
    second, best = np.sort(fit)[-2:]
    return int(fit.argmax()) if best > 0.9 and best - second > 0.03 else None


def read_graphic(img: np.ndarray, g: Graphic, samples: tuple[np.ndarray, ...]) -> tuple[int | None, int | None, int | None]:
    """(home score, away score, period) in one frame; None for what can't be read."""
    def box(b: Box) -> np.ndarray:
        return img[b[2]:b[3], b[0]:b[1], 1]

    def score(b: Box) -> int | None:
        paper = box(b)
        if np.percentile(paper, 80) < 150:
            return None  # the graphic is hidden, or the player's controls dim it
        ds = [_digit(c, samples[0]) for c in _glyphs(255 - paper, 20)]
        return int("".join(map(str, ds))) if 1 <= len(ds) <= 3 and None not in ds else None

    first = _glyphs(box(g.period), 17)[:1]
    period = _digit(first[0], samples[1]) if first else None
    return score(g.home), score(g.away), None if period is None else period + 1


def read_clock(img: np.ndarray, g: Graphic, samples: tuple[np.ndarray, ...]) -> int | None:
    """Seconds left on the game clock."""
    x0, x1, y0, y1 = g.clock
    # The colon comes through as a narrow mark
    ds = [_digit(c, samples[2]) for c in _glyphs(img[y0 + 3:y1 - 2, x0 + 2:x1 - 4, 1], 16) if c.shape[1] >= 9]
    if len(ds) != 4 or None in ds or ds[2] > 5:  # type: ignore[operator]
        return None
    return (ds[0] * 10 + ds[1]) * 60 + ds[2] * 10 + ds[3]  # type: ignore[operator]


def fix_periods(per: list[int | None], clock: list[int | None], total: list[int | None], fps: float) -> list[int | None]:
    """Move on a quarter where the broadcast forgot to: the clock ran down and went back up, with points
    scored since the graphic last changed quarter, but the quarter shown stayed the same."""
    out = list(per)
    near = max(1, round(15 * fps))
    seen = [(i, p) for i, p in enumerate(per) if p is not None]
    # Stretches showing one quarter; a stray misread doesn't end a stretch
    runs: list[list[int]] = []  # quarter, first frame, last frame, readings
    for i, p in seen:
        if runs and runs[-1][0] == p:
            runs[-1][2:] = [i, runs[-1][3] + 1]
        else:
            runs.append([p, i, i, 1])
    merged: list[list[int]] = []
    for r in runs:
        if r[3] < near:
            continue
        if merged and merged[-1][0] == r[0]:
            merged[-1][2] = r[2]
        else:
            merged.append(r)
    for quarter, a, b, _ in merged:
        points = [t for t in total[a:b + 1] if t is not None]
        if quarter >= 4 or not points:
            continue
        start = float(np.median(points[:near]))
        for i in range(a, b + 1):
            before = [c for c in clock[max(a, i - near):i] if c is not None]
            after = [c for c in clock[i:i + near] if c is not None]
            if clock[i] is None or len(before) < 5 or len(after) < near // 2:
                continue
            if np.median(before) <= 150 and min(after) >= 300 and max(after) <= 480:
                now = [t for t in total[max(a, i - near):i] if t is not None]
                if now and np.median(now) > start:
                    log.info("The graphic still showed quarter %d when the clock started over at %.0f s", quarter, i / fps)
                    out[i:b + 1] = [None if p is None else quarter + 1 for p in per[i:b + 1]]
                    break
    return out


def _still(src: Path, at: float) -> np.ndarray | None:
    raw = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{at:.1f}", "-i", str(src),
         "-frames:v", "1", "-vf", "scale=1920:1080", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"],
        capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(1080, 1920, 3) if len(raw) == 1080 * 1920 * 3 else None


def _readable(stills: list[np.ndarray], g: Graphic, samples: tuple[np.ndarray, ...]) -> int:
    import cv2
    x, y, w, h = g.place or g.crop
    n = 0
    for img in stills:
        crop = img[y:y + h, x:x + w]
        if g.place:
            crop = cv2.resize(crop, g.crop[2:], interpolation=cv2.INTER_CUBIC)
        home, away, _ = read_graphic(crop, g, samples)
        n += home is not None and away is not None
    return n


def _locate(stills: list[np.ndarray], g: Graphic) -> tuple[int, int, int, int] | None:
    """Find a graphic that isn't in its usual spot by its clock: a dark red box with a black one under it,
    in the same place in most stills."""
    import cv2
    boxes = []
    for img in stills:
        red = ((img[..., 0] > 90) & (img[..., 1] < 35) & (img[..., 2] < 40)).astype(np.uint8)
        for x, y, w, h, area in cv2.connectedComponentsWithStats(red)[2][1:]:
            if not (60 <= w <= 500 and 2.2 < w / h < 5 and area > 0.7 * w * h):
                continue
            under = img[y + h + h // 5:y + h + h // 2, x:x + w].max(2)
            if under.size and (under < 40).mean() > 0.6:
                boxes.append((x, y, w, h))
    if not boxes:
        return None
    b = np.array(boxes, float)
    alike = (np.abs(b[:, None] - b[None]) <= 10).all(2)
    group = b[alike[alike.sum(1).argmax()]]
    if len(group) < 4:
        return None
    x, y, w, h = np.median(group, 0)
    x0, x1, y0, y1 = g.clock
    sx, sy = w / (x1 - x0), h / (y1 - y0)
    left, top = round(x - x0 * sx), round(y - y0 * sy)
    width, height = round(g.crop[2] * sx), round(g.crop[3] * sy)
    if left < 0 or top < 0 or left + width > 1920 or top + height > 1080:
        return None
    return left, top, width, height


def find_graphic(src: Path, duration: float | None) -> Graphic | None:
    """The broadcast whose score graphic is in this film, and where it is, from a dozen stills across it."""
    if not duration:
        return None
    stills = [s for i in range(12) if (s := _still(src, duration * (i + 1) / 13)) is not None]
    for name, g in GRAPHICS.items():
        samples = _samples(g.samples)
        seen = _readable(stills, g, samples)
        if seen < 6 and (place := _locate(stills, g)):
            g = replace(g, place=place)
            seen = _readable(stills, g, samples)
        log.info("Looked for the %s score graphic: readable in %d of %d stills%s", name, seen, len(stills),
                 f", moved to {g.place}" if g.place else "")
        if seen >= 6:
            return g
    return None


def read_film(src: Path, g: Graphic, width: int, height: int, duration: float | None = None,
              progress: Callable[[float], None] | None = None) -> Timeline:
    samples = _samples(g.samples)
    reads, clock = [], []
    for n, img in enumerate(frames(src, g, width, height, flicker=False)):
        reads.append(read_graphic(img, g, samples))
        clock.append(read_clock(img, g, samples))
        if progress and duration and n % 600 == 0:
            progress(min(0.99, n / g.fps / duration))
    home, away = [r[0] for r in reads], [r[1] for r in reads]
    total = [None if h is None or a is None else h + a for h, a in zip(home, away)]
    tl = timeline(home, away, fix_periods([r[2] for r in reads], clock, total, g.fps), g.fps)
    tl.lag = g.lag
    return tl
