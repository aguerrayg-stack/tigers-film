"""Find made baskets by reading the scoreboard in the film.

The game film has a picture of the gym's LED scoreboard in a fixed spot. We grab
that spot twice a second, read the HOME and AWAY scores and the period off the
seven-segment digits, clean the readings up, and turn every score change into a
made-basket event: when it happened, which team, and how many points.

No Tally timing is needed, so it still works when the Tally clock was started late.

Some boards also show the last scorer: PLYR (jersey number), FOUL and PTS (that player's
total). Where they do, attach_scorers() reads who made each basket, for both teams.
"""
from __future__ import annotations

import logging
import platform
import subprocess
from collections import Counter
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Callable, Iterator

import numpy as np

log = logging.getLogger("tigers_engine")

# Segment boxes inside a digit, as fractions of its width and height (x0, x1, y0, y1).
SEGMENTS = {
    "a": (0.3, 0.7, 0.0, 0.15), "b": (0.7, 1.0, 0.18, 0.4), "c": (0.7, 1.0, 0.6, 0.82),
    "d": (0.3, 0.7, 0.85, 1.0), "e": (0.0, 0.3, 0.6, 0.82), "f": (0.0, 0.3, 0.18, 0.4),
    "g": (0.3, 0.7, 0.4, 0.6),
}
SEG_ORDER = "abcdefg"
# This board draws 9 without the bottom bar.
DIGITS = {0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcfg"}
_PATTERNS = {d: np.array([s in p for s in SEG_ORDER]) for d, p in DIGITS.items()}
_HOOKED_SEVEN = np.array([s in "abcf" for s in SEG_ORDER])
BLANK = -2  # digit is dark (a leading zero that isn't shown)


@dataclass
class Layout:
    """Where the scoreboard is. Coordinates are for 1920x1080 film; other sizes are scaled."""
    crop: tuple[int, int, int, int] = (0, 875, 330, 200)  # x, y, w, h of the scoreboard picture
    # Digit boxes inside the crop: x0, x1, y0, y1
    home_tens: tuple[int, int, int, int] = (39, 59, 80, 116)
    home_ones: tuple[int, int, int, int] = (65, 86, 80, 116)
    away_tens: tuple[int, int, int, int] = (250, 271, 80, 116)
    away_ones: tuple[int, int, int, int] = (277, 298, 80, 116)
    period: tuple[int, int, int, int] = (152, 170, 83, 109)
    # Boards with a PLYR / FOUL / PTS panel: player tens, player ones, points tens, points ones, fouls
    player: tuple[tuple[int, int, int, int], ...] = ()
    # Game clock digits: ten minutes, minutes, ten seconds, seconds. Under a minute the board shows 26.8 in the first three
    clock: tuple[tuple[int, int, int, int], ...] = ()
    # Which brightness to read: "green" suits white/yellow digits, "max" also sees pure red LEDs
    channel: str = "green"
    # The guest score is outside the picture, so only the home team's baskets can be found
    home_only: bool = False
    # This board draws 7 with the upper left bar lit
    hooked_seven: bool = False
    # Unlit bars show grey on some boards: a digit with nothing brighter than `dark` is off, and a bar
    # is lit when it's brighter than `lit` times the digit's brightest one
    dark: float = 90.0
    lit: float = 0.5
    fps: float = 2.0

    @classmethod
    def from_json(cls, data: dict | None) -> "Layout":
        if not data:
            return cls()
        def tup(v):
            return tuple(tup(x) for x in v) if isinstance(v, list) else v
        known = {k: tup(v) for k, v in data.items() if k in cls.__dataclass_fields__}
        return cls(**known)

    def cells(self) -> list[tuple[int, int, int, int]]:
        return [self.home_tens, self.home_ones, self.away_tens, self.away_ones, self.period, *self.player]


# Scoreboards seen so far. Every film puts the gym's scoreboard in the same corner.
LAYOUTS: dict[str, Layout] = {
    # McAllen High: red/white digits, HOME left, AWAY right.
    "mcallen": Layout(player=((101, 118, 143, 171), (121, 138, 143, 171), (185, 202, 143, 171),
                              (206, 223, 143, 171), (153, 170, 143, 171)),
                      clock=((110, 128, 6, 45), (134, 156, 6, 45), (171, 193, 6, 45), (196, 220, 6, 45))),
    # Mercedes (home gym): yellow digits, TIGERS left, VISITOR right; a score of 0 is dark.
    "mercedes": Layout(home_tens=(30, 52, 53, 91), home_ones=(57, 80, 53, 91),
                       away_tens=(259, 281, 53, 91), away_ones=(285, 308, 53, 91), period=(156, 172, 60, 85),
                       clock=((108, 130, 7, 44), (134, 157, 7, 44), (172, 195, 7, 44), (199, 221, 7, 44))),
    # Weslaco East: red digits, WILDCATS left, GUEST right.
    "weslaco_east": Layout(home_tens=(33, 51, 85, 119), home_ones=(56, 75, 85, 119),
                           away_tens=(222, 240, 85, 119), away_ones=(245, 264, 85, 119), period=(136, 150, 89, 115),
                           channel="max",
                           clock=((94, 112, 20, 54), (117, 136, 20, 54), (150, 169, 20, 54), (174, 193, 20, 54))),
    # Weslaco High: PANTHERS left; the picture cuts off the GUEST score after its first digit.
    "weslaco_high": Layout(home_tens=(88, 111, 78, 115), home_ones=(116, 140, 78, 115), away_tens=(301, 325, 78, 115),
                           away_ones=(301, 325, 78, 115), period=(204, 225, 81, 113), home_only=True, hooked_seven=True,
                           clock=((160, 182, 3, 44), (184, 208, 3, 44), (221, 245, 3, 44), (247, 271, 3, 44))),
    # Brownsville Hanna: a smaller board in the same corner, HANNA left, VISITOR right; unlit bars show grey.
    "hanna": Layout(home_tens=(29, 52, 128, 167), home_ones=(56, 79, 128, 167),
                    away_tens=(262, 285, 128, 167), away_ones=(290, 314, 128, 167), period=(157, 174, 155, 182),
                    dark=150, lit=0.8,
                    clock=((109, 130, 103, 141), (136, 157, 103, 141), (172, 193, 103, 141), (199, 221, 103, 141))),
}


@dataclass
class ScoreChange:
    side: str            # "home" or "away"
    before: int
    after: int
    t_last_before: float  # last time the old score was seen (film seconds)
    t_first_after: float  # first time the new score was seen
    period: int | None
    jersey: str | None = None        # who scored, when the board shows it
    jersey_sure: bool = False        # the player's point total on the board went up by exactly this basket

    @property
    def points(self) -> int:
        return self.after - self.before

    @property
    def gap(self) -> float:
        return self.t_first_after - self.t_last_before


@dataclass
class Timeline:
    times: np.ndarray
    home: list[int | None]
    away: list[int | None]
    period: list[int | None]
    changes: list[ScoreChange] = field(default_factory=list)
    readable: float = 0.0  # share of frames where both scores could be read
    home_only: bool = False  # the guest score isn't in the picture
    # A broadcast's score graphic is updated by hand: the basket was between this many seconds before
    # the change (longest, usual, shortest). None for a gym's own board, which follows within a second or two.
    lag: tuple[float, float, float] | None = None

    def basket_at(self, c: ScoreChange) -> float:
        """About when the ball went in (for a gym's board, when the score went up)."""
        return max(0.0, c.t_first_after - (self.lag[1] if self.lag else 0.0))

    def final(self) -> tuple[int, int]:
        h = [c.after for c in self.changes if c.side == "home"]
        a = [c.after for c in self.changes if c.side == "away"]
        return (h[-1] if h else 0, a[-1] if a else 0)


# ---------- reading frames ----------

def frames(src: Path, layout: Layout, width: int, height: int, flicker: bool = True) -> Iterator[np.ndarray]:
    """Yield the scoreboard crop (H x W x 3, uint8) at layout.fps from the film.

    lagfun keeps each pixel's recent peak, so LED digits that flicker between
    video frames still come through lit. Printed graphics (flicker=False) don't need it."""
    x, y, w, h = layout.crop
    scale = ""
    if (width, height) != (1920, 1080):
        scale = "scale=1920:1080,"
    fit = ""
    if place := getattr(layout, "place", None):  # a graphic that was moved and stretched: bring it back to size
        fit = f",scale={w}:{h}"
        x, y, w, h = place
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error"]
    if platform.system() == "Darwin":
        cmd += ["-hwaccel", "videotoolbox"]
    cmd += ["-i", str(src), "-an", "-vf", f"{scale}crop={w}:{h}:{x}:{y}{fit},{'lagfun=decay=0.85,' if flicker else ''}fps={layout.fps}",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"]
    w, h = layout.crop[2:]
    size = w * h * 3
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    assert proc.stdout
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3)
    finally:
        proc.stdout.close()
        proc.wait()


def segment_levels(img: np.ndarray, layout: Layout) -> np.ndarray:
    """Brightness of each segment of each digit: shape (digits, 7 segments).

    Lit LED segments are near white; unlit ones are dim grey on a blue board, so the
    green channel separates them best. Pure red LEDs are dark in green, so those boards
    use the brightest channel instead."""
    g = img.max(axis=2) if layout.channel == "max" else img[..., 1]
    cells = layout.cells()
    out = np.zeros((len(cells), 7), np.float32)
    for k, (x0, x1, y0, y1) in enumerate(cells):
        w, h = x1 - x0, y1 - y0
        for s, name in enumerate(SEG_ORDER):
            sx0, sx1, sy0, sy1 = SEGMENTS[name]
            X0 = int(round(x0 + sx0 * w)); X1 = max(X0 + 1, int(round(x0 + sx1 * w)))
            Y0 = int(round(y0 + sy0 * h)); Y1 = max(Y0 + 1, int(round(y0 + sy1 * h)))
            out[k, s] = np.percentile(g[Y0:Y1, X0:X1], 85)
    return out


def read_digit(levels: np.ndarray, layout: Layout | None = None) -> int | None:
    """One digit from its 7 segment levels. None when it can't be read.

    The board's LEDs flicker, so the camera sometimes catches a digit half lit; those
    frames come back as None and the cleanup step fills the gaps."""
    layout = layout or Layout()
    top = float(levels.max())
    if top < layout.dark:
        return BLANK
    if top < 150:
        return None
    lit = levels > max(75.0, layout.lit * top)
    if layout.hooked_seven and (lit == _HOOKED_SEVEN).all():
        return 7
    ranked = sorted((int((lit != p).sum()), d) for d, p in _PATTERNS.items())
    if ranked[0][0] == 0:
        return ranked[0][1]
    if ranked[0][0] == 1 and ranked[1][0] > 1:
        return ranked[0][1]
    return None


def read_score(tens: int | None, ones: int | None) -> int | None:
    if ones is None or ones == BLANK or tens is None:
        return None
    return ones if tens == BLANK else tens * 10 + ones


# ---------- cleanup ----------

def _runs(values: list[int | None], min_len: int = 3) -> list[tuple[int, int, int, int]]:
    """Runs of the same reading: (value, first index, last index, how many readings)."""
    out, cur, start, last, n = [], None, 0, 0, 0
    for i, v in enumerate(values):
        if v is None:
            continue
        if v == cur:
            n += 1; last = i
            continue
        if cur is not None and n >= min_len:
            out.append((cur, start, last, n))
        cur, start, last, n = v, i, i, 1
    if cur is not None and n >= min_len:
        out.append((cur, start, last, n))
    return out


def _monotonic(runs: list[tuple[int, int, int, int]]) -> list[tuple[int, int, int, int]]:
    """Scores only go up. Keep the best-supported chain of runs that never goes down."""
    n = len(runs)
    if not n:
        return []
    best = [r[3] for r in runs]
    prev = [-1] * n
    for j in range(n):
        for i in range(j):
            if runs[i][0] <= runs[j][0] and best[i] + runs[j][3] > best[j]:
                best[j] = best[i] + runs[j][3]; prev[j] = i
    j = int(np.argmax(best)); chain = []
    while j >= 0:
        chain.append(runs[j]); j = prev[j]
    merged: list[tuple[int, int, int, int]] = []
    for v, s, e, c in reversed(chain):
        if merged and merged[-1][0] == v:
            merged[-1] = (v, merged[-1][1], e, merged[-1][3] + c)
        else:
            merged.append((v, s, e, c))
    return merged


def _period_at(periods: list[int | None], i: int, span: int = 60) -> int | None:
    near = Counter(p for p in periods[max(0, i - span): i + span] if p not in (None, BLANK) and 1 <= p <= 8)
    return near.most_common(1)[0][0] if near else None


def build_timeline(levels: list[np.ndarray], fps: float, layout: Layout | None = None) -> Timeline:
    layout = layout or Layout()
    home, away, per = [], [], []
    for lv in levels:
        d = [read_digit(lv[k], layout) for k in range(5)]
        home.append(read_score(d[0], d[1]))
        away.append(None if layout.home_only else read_score(d[2], d[3]))
        per.append(d[4] if d[4] not in (BLANK,) else None)
    tl = timeline(home, away, per, fps, layout.home_only)
    if levels and len(levels[0]) >= 10:
        attach_scorers(tl.changes, player_runs(levels, fps))
    return tl


def timeline(home: list[int | None], away: list[int | None], per: list[int | None], fps: float,
             home_only: bool = False) -> Timeline:
    """Clean up the frame-by-frame readings and list every score change."""
    times = np.arange(len(home)) / fps
    tl = Timeline(times=times, home=home, away=away, period=per, home_only=home_only)
    tl.readable = float(np.mean([h is not None and (a is not None or home_only) for h, a in zip(home, away)])) if home else 0.0
    for side, vals in (("home", home), ("away", away)):
        chain = _monotonic(_runs(vals))
        if chain and chain[0][0] != 0:
            # The board shows 0 as dark here, or the film started late: assume the old
            # score was up until just before the first reading.
            first_idx = max(0, chain[0][1] - 2)
            chain.insert(0, (0, first_idx, first_idx, 0))
        for a, b in zip(chain, chain[1:]):
            # First single reading of the new score after the old one was last seen
            first = next((i for i in range(a[2] + 1, b[1] + 1) if vals[i] == b[0]), b[1])
            tl.changes.append(ScoreChange(side, a[0], b[0], float(times[a[2]]), float(times[first]), _period_at(per, first)))
    tl.changes.sort(key=lambda c: c.t_first_after)
    return tl


# ---------- who scored (boards with a PLYR panel) ----------

@dataclass
class PlayerRun:
    """A stretch where the board showed one player: jersey number, points and fouls."""
    jersey: int
    points: int
    fouls: int
    start: float
    end: float


def player_runs(levels: list[np.ndarray], fps: float, min_len: int = 3) -> list[PlayerRun]:
    readings = []
    for lv in levels:
        d = [read_digit(x) for x in lv[5:10]]
        jersey, points, fouls = read_score(d[0], d[1]), read_score(d[2], d[3]), d[4]
        ok = jersey is not None and points is not None and fouls not in (None, BLANK)
        # Glow inside a 0 can read as 8; nobody has 8 fouls.
        readings.append((jersey, points, 0 if fouls == 8 else fouls) if ok else None)
    return [PlayerRun(*v, start / fps, last / fps) for v, start, last, _ in _runs(readings, min_len)]


def attach_scorers(changes: list[ScoreChange], runs: list[PlayerRun], late: float = 25.0) -> None:
    """Name the scorer of each change from the PLYR panel.

    The operator enters the player right after a basket, so the panel switches to that player
    with their new total. The total has to go up by what the basket was worth, which rules out
    the panel showing a player for a foul. The panel doesn't say which team, so totals are kept
    per side. When a total jumps by more than one basket, an earlier basket was never credited on
    screen; if exactly one nameless basket of that side fits the difference, it was this player's.
    """
    total: dict[tuple[str, int], int] = {}
    seen: dict[tuple[str, int], float] = {}
    for i, c in enumerate(changes):
        until = min(c.t_first_after + late, changes[i + 1].t_first_after + 1 if i + 1 < len(changes) else float("inf"))
        near = [r for r in runs if c.t_last_before - 1 <= r.start <= until]
        gained = lambda r: r.points - total.get((c.side, r.jersey), 0)  # noqa: E731
        hit = next((r for r in near if gained(r) == c.points), None)
        if hit:
            c.jersey, c.jersey_sure = str(hit.jersey), c.points <= 3
        else:
            for r in near:
                extra = gained(r) - c.points
                if not 1 <= extra <= 3 or r.start < c.t_first_after - 1:
                    continue
                since = seen.get((c.side, r.jersey), -1.0)
                missed = [m for m in changes[:i] if m.side == c.side and not m.jersey
                          and m.points == extra and m.t_first_after > since]
                if len(missed) == 1:
                    hit = r
                    c.jersey = missed[0].jersey = str(r.jersey)
                    break
        if hit:
            total[(c.side, hit.jersey)] = hit.points
            seen[(c.side, hit.jersey)] = c.t_first_after


def read_film(src: Path, layouts: dict[str, Layout], width: int, height: int, duration: float | None = None,
              progress: Callable[[float], None] | None = None) -> tuple[str, Timeline]:
    """Read the film once and decode it with every candidate layout; keep the one that reads best."""
    names = list(layouts)
    first = layouts[names[0]]
    assert all(layouts[n].crop == first.crop and layouts[n].fps == first.fps for n in names), "layouts must share a crop"
    levels: dict[str, list[np.ndarray]] = {n: [] for n in names}
    for n, img in enumerate(frames(src, first, width, height)):
        for name in names:
            levels[name].append(segment_levels(img, layouts[name]))
        if progress and duration and n % 600 == 0:
            progress(min(0.99, n / first.fps / duration))
    # One team's score is easier to misread by chance than two, so a home-only layout has to win clearly.
    best = max(((name, build_timeline(levels[name], first.fps, layouts[name])) for name in names),
               key=lambda x: x[1].readable * (0.5 if layouts[x[0]].home_only else 1.0))
    return best


# ---------- clip windows ----------

def clip_window(c: ScoreChange, lag: tuple[float, float, float] | None = None) -> tuple[float, float]:
    """Film seconds to clip for a score change.

    The scoreboard goes up a second or two after the ball goes in. Field goals get the
    possession before it. A +1 is a free throw, and the clip starts early enough to
    show the other attempt too, made or missed. When the board was hidden for a
    while, the clip widens to cover the gap (up to 30 s); after a very long dark
    stretch it starts where the board went dark.

    With a late score graphic the whole window moves back, and is wider because the delay varies."""
    if lag:
        longest, usual, shortest = lag
        moved = replace(c, t_last_before=max(0.0, c.t_last_before - usual), t_first_after=max(0.0, c.t_first_after - usual))
        start, end = clip_window(moved)
        return max(0.0, start - (longest - usual) / 2), max(end, c.t_first_after - shortest + 1)
    after = 3.0
    before = 15.0 if c.points == 1 else 10.0
    start = c.t_first_after - before
    if c.gap > 4:
        start = max(c.t_last_before - 2.0, c.t_first_after - 30.0)
        start = min(start, c.t_first_after - before)
    if c.gap > 30:
        # Long dark stretch: in the McAllen film the basket came right after the board went
        # dark and a timeout filled the rest, so anchor on when it went dark.
        start = c.t_last_before - 4.0
        return max(0.0, start), start + 40.0
    return max(0.0, start), c.t_first_after + after


def confidence(c: ScoreChange) -> float:
    if c.points < 1 or c.points > 3:
        return 0.3
    if c.gap <= 2:
        return 0.95
    if c.gap <= 8:
        return 0.8
    return 0.6
