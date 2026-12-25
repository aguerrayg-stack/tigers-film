"""Read the score graphic a TV or web broadcast draws over the picture.

A film recorded off a stream has no picture of the gym's scoreboard, but its score graphic is
sharper: printed digits, always in the same spot. Each digit is compared with samples of that
broadcast's lettering. Add a broadcast by giving its spots here and its digits in `models/`.
"""
from __future__ import annotations

import logging
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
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
    samples: str  # name of the files with the score's digits (0 to 9) and the period's (1 to 4)
    # Seconds from the basket to the graphic changing: longest, usual, shortest
    lag: tuple[float, float, float]
    fps: float = 2.0


GRAPHICS = {
    # RSLN streams of Valley games: visitors on top, home below, dark digits on light boxes, bottom right.
    "rsln": Graphic(crop=(1302, 902, 580, 110), away=(290, 388, 8, 50), home=(290, 388, 60, 101),
                    period=(440, 572, 66, 101), samples="rsln",
                    # Seen on 16 baskets of Lopez at Mission Veterans (12/21/26): 3.5 to 13 s, mostly 7 to 11.
                    lag=(14.0, 9.0, 3.0)),
}
SIZE = 20  # digits are compared at this height and width


def _samples(name: str) -> tuple[np.ndarray, np.ndarray]:
    """The score's digits and the period's, which are set in another typeface."""
    out = []
    for part in ("digits", "period"):
        a = np.load(Path(__file__).parent / "models" / f"{name}_{part}.npy").astype(np.float32)
        a = a.reshape(len(a), -1)
        out.append(a / np.linalg.norm(a, axis=1, keepdims=True))
    return out[0], out[1]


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


def read_graphic(img: np.ndarray, g: Graphic, samples: tuple[np.ndarray, np.ndarray]) -> tuple[int | None, int | None, int | None]:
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


def find_graphic(src: Path, duration: float | None) -> str | None:
    """The broadcast whose score graphic is in this film, from a dozen stills across it."""
    if not duration:
        return None
    for name, g in GRAPHICS.items():
        samples = _samples(g.samples)
        x, y, w, h = g.crop
        seen = 0
        for i in range(12):
            raw = subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{duration * (i + 1) / 13:.1f}", "-i", str(src),
                 "-frames:v", "1", "-vf", f"scale=1920:1080,crop={w}:{h}:{x}:{y}", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"],
                capture_output=True).stdout
            if len(raw) == w * h * 3:
                home, away, _ = read_graphic(np.frombuffer(raw, np.uint8).reshape(h, w, 3), g, samples)
                seen += home is not None and away is not None
        log.info("Looked for the %s score graphic: readable in %d of 12 stills", name, seen)
        if seen >= 6:
            return name
    return None


def read_film(src: Path, name: str, width: int, height: int, duration: float | None = None,
              progress: Callable[[float], None] | None = None) -> Timeline:
    g = GRAPHICS[name]
    samples = _samples(g.samples)
    reads = []
    for n, img in enumerate(frames(src, g, width, height, flicker=False)):
        reads.append(read_graphic(img, g, samples))
        if progress and duration and n % 600 == 0:
            progress(min(0.99, n / g.fps / duration))
    tl = timeline([r[0] for r in reads], [r[1] for r in reads], [r[2] for r in reads], g.fps)
    tl.lag = g.lag
    return tl
