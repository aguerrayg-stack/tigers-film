"""Turn what the film watcher saw (shots.py) into missed shots.

1. find_shots: every time the ball got to a hoop like a shot. Distances are in rim widths from the
   middle of the rim, so the camera's panning and zoom cancel out.
2. sort_shots: which of them were live shots and which were free throws (the game clock stands still),
   which went in (the scoreboard went up), and which team took them (each team shoots at one hoop a half).

What is left are the misses. Tested on film the finder had never seen (Weslaco High, December 2026):
100 of the 109 shots and 54 of the 62 misses Hudl's staff listed.
"""
from __future__ import annotations

from bisect import bisect_left
from dataclasses import dataclass, field

import numpy as np

FPS = 30
FINDER = 3  # goes up when the finder changes enough that old films are worth doing again
BALL, RIM = 0, 1
QUARTER_S = 8 * 60


@dataclass
class Shot:
    t: float  # film second the ball got to the hoop
    first: float
    last: float
    high: float
    dip: float = 0.0  # how far below the rim a tip-in started
    hoop: str = "L"   # the hoop on the left or right of the court
    # Free throws
    line_path: bool = False  # came in on the path of a set shot from the line
    hand: float = 0.0        # from which side
    camera: float | None = None  # how much the camera moved just before
    live: bool | None = None     # the game clock was running; None when it can't be seen
    kind: str = ""  # "fg", "ft" or "dead" (a ball thrown up after the whistle)
    side: str | None = None
    made: bool = False
    make: int | None = None  # which made basket it was
    rebound: str | None = None  # after a miss, "off" or "def" when the film makes it plain
    fouled: bool = False     # free throws followed, so it probably isn't a missed shot on the stat sheet
    clock: float | None = None
    period: int | None = None


@dataclass
class Make:
    """A score change at `t`: the ball went in between `lo` and `hi`, usually `usual` seconds before it."""
    t: float
    lo: float
    hi: float
    side: str
    points: int
    period: int | None
    usual: float = 1.3


@dataclass
class Film:
    """What the watcher saw, over the whole film."""
    balls: dict[int, list[tuple[float, float, float, float]]] = field(default_factory=dict)
    rims: dict[int, tuple[float, float, float]] = field(default_factory=dict)  # middle x, y and width in the picture
    clock: list[tuple[float, float | None, float | None]] = field(default_factory=list)
    sides: dict[int, str] = field(default_factory=dict)  # which hoop, told by the gym around it

    def hoop(self, a: int, b: int, least: int = 1) -> str | None:
        """The hoop the film shows between two frames, "L" or "R". Without the gym to go by, it is the half of
        the picture the rim is in, which only works when the camera hardly turns."""
        if self.sides:
            seen = [self.sides[f] for f in range(a, b) if f in self.sides]
            return max("LR", key=seen.count) if seen else None
        xs = [self.rims[f][0] for f in range(a, b) if f in self.rims]
        return None if len(xs) < least else "L" if np.median(xs) < 960 else "R"


def read_pieces(pieces: list[dict]) -> Film:
    """Join the pieces and measure every ball from the rim."""
    film, seen = Film(), {}
    for d in sorted(pieces, key=lambda d: d["t0"]):
        o = round(d["t0"] * FPS)
        film.clock += [tuple(c) for c in d.get("clock", [])]
        film.sides.update({o + f: side for f, side in d.get("hoop", [])})
        for f, boxes in ((x[0], x[1]) for x in d["f"]):
            rims = [b for b in boxes if b[5] == RIM and b[4] > 0.3]
            if rims:
                b = max(rims, key=lambda b: b[4])
                film.rims[o + f] = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, b[2] - b[0])
            seen.setdefault(o + f, []).extend(b for b in boxes if b[5] == BALL)
    if len(film.rims) < 5:
        return film
    at = sorted(film.rims)
    known = np.array([film.rims[f] for f in at])
    frames = [f for f in seen if seen[f]]
    x, y, w = (np.interp(frames, at, known[:, k]) for k in range(3))
    for n, f in enumerate(frames):
        i = bisect_left(at, f)
        if min(abs(at[min(i, len(at) - 1)] - f), abs(at[max(i - 1, 0)] - f)) > 15:
            continue
        film.balls[f] = [(((b[0] + b[2]) / 2 - x[n]) / w[n], ((b[1] + b[3]) / 2 - y[n]) / w[n], b[4], (b[2] - b[0]) / w[n])
                         for b in seen[f]]
    _drop_fixed(film.balls)
    return film


def _drop_fixed(balls: dict[int, list]) -> None:
    """Take out a part of the hoop that looks like a ball, like the bracket behind Hanna's rims: finds
    at the rim that come back in exactly the same spot all game. A real ball there keeps moving."""
    def at_rim(b: tuple) -> bool:
        return abs(b[0]) < 1.2 and -0.9 < b[1] < 0.3

    still = [(f // FPS, b[0], b[1]) for f in balls for b in balls[f] if at_rim(b) and any(
        abs(b[0] - o[0]) < 0.06 and abs(b[1] - o[1]) < 0.06 for k in range(4, 11) for o in balls.get(f - k, ()))]
    if not still:
        return
    s = np.array(still)
    spots: list[np.ndarray] = []
    for u, v in s[:, 1:]:
        near = s[(np.abs(s[:, 1] - u) < 0.08) & (np.abs(s[:, 2] - v) < 0.08)]
        if len(set(near[:, 0])) >= 8 and not any(np.abs(p - (u, v)).max() < 0.04 for p in spots):
            spots.append(np.array((u, v)))
    for f in balls if spots else ():
        balls[f] = [b for b in balls[f] if not (at_rim(b) and any(max(abs(b[0] - p[0]), abs(b[1] - p[1])) < 0.1 for p in spots))]


# ---------- shots ----------

def _flights(balls: dict[int, list]) -> list[np.ndarray]:
    """Link ball finds into flights: rows of frame, across, down, confidence, size."""
    def ahead(t: list, f: int) -> tuple[float, float]:
        if len(t) < 3:
            return t[-1][1:3]
        a, b = t[-3], t[-1]
        dt, k = max(1, b[0] - a[0]), min(f - b[0], 3)
        return b[1] + (b[1] - a[1]) / dt * k, b[2] + (b[2] - a[2]) / dt * k

    flights: list[list] = []
    flying: list[list] = []
    for f in sorted(balls):
        here = [b for b in balls[f] if b[2] > 0.25]
        flying = [t for t in flying if f - t[-1][0] <= 8]
        guess = [ahead(t, f) for t in flying]
        pairs = sorted((np.hypot(b[0] - u, b[1] - v), i, j) for i, (u, v) in enumerate(guess) for j, b in enumerate(here))
        used_t, used_b = set(), set()
        for d, i, j in pairs:
            if i in used_t or j in used_b or d > 0.55 * (1 + 0.35 * (f - flying[i][-1][0])):
                continue
            flying[i].append((f, *here[j]))
            used_t.add(i)
            used_b.add(j)
        for j, b in enumerate(here):
            if j not in used_b:
                t = [(f, *b)]
                flying.append(t)
                flights.append(t)
    return [np.array(t) for t in flights if len(t) >= 3]


def _at_rim(balls: dict[int, list]) -> list[Shot]:
    """Three or more frames with the ball at the rim, and above it at some point."""
    near: list[list[tuple[int, float]]] = []
    for f in sorted(balls):
        for u, v, conf, _ in balls[f]:
            if conf > 0.35 and abs(u) < 1.1 and -1.8 < v < 0.35:
                if near and f - near[-1][-1][0] < FPS:
                    near[-1].append((f, v))
                else:
                    near.append([(f, v)])
    out = []
    for e in near:
        if len({f for f, _ in e}) >= 3 and min(v for _, v in e) < -0.6:
            t = e[0][0] / FPS
            out.append(Shot(t, t, t, t))
    return out


def _tossed(flights: list[np.ndarray]) -> list[tuple[Shot, bool]]:
    """High points of flights near the hoop: layups that were blocked or fell short, putbacks and tip-ins."""
    out = []
    for a in flights:
        f, u, v = a[:, 0], a[:, 1], a[:, 2]
        if len(a) < 5 or (np.ptp(u) < 0.25 and np.ptp(v) < 0.25):
            continue
        for i in range(len(a)):
            if abs(u[i]) >= 2.2 or v[i] >= 1.0 or v[i] > v[(f >= f[i] - 24) & (f <= f[i] + 24)].min() + 1e-9:
                continue
            rise = v[(f >= f[i] - 24) & (f <= f[i])].max() - v[i]
            dip, t = float(v[i] + rise), float(f[i] / FPS)
            # A tip-in rises less, but from below the rim to above it
            if rise >= 2.2 or (rise >= 1.5 and dip > 0.7 and v[i] < -0.6):
                out.append((Shot(t, t, t, t, dip), True))
    return out


def _falling(flights: list[np.ndarray]) -> list[Shot]:
    """A high ball coming down close to the rim, even if it hits nothing: airballs and wide shots."""
    out = []
    for a in flights:
        i = int(a[:, 2].argmin())
        down = a[i:]
        if len(a) < 6 or a[i, 2] > -2 or len(down) < 4:
            continue
        f0 = down[0, 0]
        v = np.polyfit(down[:, 0] - f0, down[:, 2], 2 if len(down) > 5 else 1)
        u = np.polyfit(down[:, 0] - f0, down[:, 1], 1)
        for k in np.arange(0, down[-1, 0] - f0 + 20):
            if np.polyval(v, k) >= -0.4:
                if abs(np.polyval(u, k)) < 1.8 and np.polyval(np.polyder(v), k) > 0.05:
                    t = float((f0 + k) / FPS)
                    out.append(Shot(t, t, t, t))
                break
    return out


def find_shots(film: Film) -> list[Shot]:
    flights = _flights(film.balls)
    shots: list[Shot] = []
    for s, tossed in sorted([(s, False) for s in _at_rim(film.balls)] + _tossed(flights), key=lambda x: x[0].t):
        if shots:
            again = tossed and s.dip > 0.7 and s.t - shots[-1].first >= 1 and s.t - shots[-1].high > 0.5
            if s.t - shots[-1].last < 1.3 and not again:
                shots[-1].last = s.t
                continue
        shots.append(s)
    for s in _falling(flights):
        if not any(o.first - 1.3 < s.t < o.last + 1.3 for o in shots):
            shots.append(s)
    shots.sort(key=lambda s: s.t)

    out: list[Shot] = []
    for s in shots:
        # A ball that is too big or small for the rim is closer to or farther from the camera: a pass
        f = s.t * FPS
        sizes = [b[3] for k in range(round(f) - 12, round(f) + 31) for b in film.balls.get(k, ())
                 if b[2] > 0.35 and abs(b[0]) < 1.6 and -2.5 < b[1] < 1.2]
        if sizes and not 0.45 <= np.median(sizes) <= 0.72:
            continue
        if out and s.t - out[-1].t < 1:
            continue
        _look_at_line(s, film, flights)
        s.hoop = film.hoop(round(f) - 15, round(f) + 16) or film.hoop(round(f) - 75, round(f) + 76) or "R"
        out.append(s)
    return out


def _look_at_line(s: Shot, film: Film, flights: list[np.ndarray]) -> None:
    """Did the ball come in on the path of a free throw, and was the camera still?"""
    f = s.first * FPS
    rims = np.array([film.rims[k] for k in range(round(f) - 36, round(f) + 1) if k in film.rims])
    if len(rims) > 8:
        lo, hi = np.percentile(rims[:, :2], [10, 90], axis=0)
        s.camera = float((hi - lo).max() / np.median(rims[:, 2]))
    for a in flights:
        if len(a) < 6 or a[0, 0] > f - 5 or a[-1, 0] < f - 6 or a[0, 0] > f + 4:
            continue
        a = a[a[:, 0] <= f + 4]

        def back(dt: float) -> tuple[float, float] | None:
            at = f - dt * FPS
            return None if a[0, 0] > at else (float(np.interp(at, a[:, 0], a[:, 1])), float(np.interp(at, a[:, 0], a[:, 2])))

        late = a[a[:, 0] >= f - 20]
        if not len(late):
            continue
        top, near, far = late[:, 2].min(), back(0.3) or back(0.2), back(0.6)
        if (near and 2.3 <= abs(near[0]) <= 3.8 and -2.8 <= near[1] <= -1.5 and -3 <= top <= -1.6
                and (far is None or (4.3 <= abs(far[0]) <= 6.3 and -2.3 <= far[1] <= -0.2))):
            s.line_path, s.hand = True, float(np.sign(near[0]))


# ---------- the game clock ----------

def clock_running(clock: list, times: list[float], t: float) -> bool | None:
    """Whether the game clock was running while the ball was on its way."""
    i = bisect_left(times, t + 0.1)
    near = [c for c in clock[max(0, i - 3):i] if c[0] > t - 1.7]
    likes = [c[2] for c in near if c[2] is not None]
    if len(likes) >= 2:
        return min(likes) < 0.965
    # Too dark, or the start of a piece of film: compare what could be read instead
    reads = [c[1] for c in clock[max(0, i - 6):i + 2] if c[1] is not None and t - 3 < c[0] < t + 1]
    if len(reads) >= 2 and reads[0] != reads[-1]:
        return True
    return None


def quarters(clock: list, makes: list[Make]) -> list[tuple[float, float]]:
    """Stretches of film with the game being played. Clocks also count down before the game and at
    halftime, when both teams are warming up. Each countdown starts with the clock jumping up, and
    the ones with points scored are the quarters."""
    if not makes:
        return []
    reads = [(t, c) for t, c, _ in clock if c is not None and c <= 20 * 60]
    # A misread digit lasts a look or two; a real change stays
    kept = []
    for i, (t, c) in enumerate(reads):
        around = [x for _, x in reads[max(0, i - 3):i + 4]]
        if len(around) >= 5 and abs(c - float(np.median(around))) <= 4:
            kept.append((t, c))
    runs: list[list[tuple[float, float]]] = []
    for t, c in kept:
        if runs and c <= runs[-1][-1][1] + 30:
            runs[-1].append((t, c))
        else:
            runs.append([(t, c)])
    out = []
    for r in runs:
        inside = [m for m in makes if r[0][0] - 5 <= m.t <= r[-1][0] + 5]
        if not inside or r[0][1] > QUARTER_S + 5:
            continue
        end = next((t for t, c in r if c <= 0.05), r[-1][0])
        out.append((r[0][0], max(end, inside[-1].t) + 3))
    covered = sum(any(a - 5 <= m.t <= b + 5 for a, b in out) for m in makes)
    if len(r := kept) > 100 and covered >= 0.8 * len(makes):
        return out
    # No clock to go by: from shortly before the first basket to shortly after the last, without halftime
    first = [m.t for m in makes if (m.period or 1) <= 2]
    second = [m.t for m in makes if (m.period or 1) > 2]
    halves = [h for h in (first, second) if h]
    return [(min(h) - (120 if h is first else 60), max(h) + 45) for h in halves]


# ---------- makes, teams, free throws ----------

def _match(shots: list[Shot], makes: list[tuple[int, Make]], early: float = 0.5) -> None:
    """Pair shots with the score changes they caused, in order, as many as possible. A shot can be up
    to `early` seconds before the score's window. Marks the shots; makes already taken don't come in."""
    n, m = len(shots), len(makes)
    best = np.zeros((n + 1, m + 1))
    step = np.zeros((n + 1, m + 1), int)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            s, k = shots[i - 1], makes[j - 1][1]
            opts = [(best[i - 1, j], 1), (best[i, j - 1], 2)]
            if k.lo - early <= s.t <= k.hi + 0.7:
                # A score can't come before its shot, so one that close is more likely the ball in the net
                off = abs(k.t - k.usual - s.t) + (2 if s.t > k.hi else 0)
                opts.append((best[i - 1, j - 1] + 1 - 0.05 * min(off, 10), 3))
            best[i, j], step[i, j] = max(opts)
    i, j = n, m
    while i and j:
        if step[i, j] == 3:
            shots[i - 1].made, shots[i - 1].make = True, makes[j - 1][0]
            i, j = i - 1, j - 1
        elif step[i, j] == 1:
            i -= 1
        else:
            j -= 1


def hoops(shots: list[Shot], makes: list[Make]) -> tuple[float, str] | None:
    """(film second they switched ends, the side shooting at the left hoop before that), from the makes."""
    votes = []
    for m in makes:
        near = [s for s in shots if s.kind == "fg" and m.lo <= s.t <= m.hi]
        if m.points in (2, 3) and near and len({s.hoop for s in near}) == 1:
            votes.append((m.t, m.period, (near[0].hoop == "L") == (m.side == "us")))  # "us" shoots left
    if len(votes) < 4:
        return None
    # The most votes explained by one switch; it is at halftime, so quarters settle a tie
    best = None
    for i in range(len(votes) + 1):
        for us_left in (True, False):
            right = sum(v == us_left for *_, v in votes[:i]) + sum(v != us_left for *_, v in votes[i:])
            half = sum(((p or 1) <= 2) == (k < i) for k, (_, p, _) in enumerate(votes))
            if best is None or (right, half) > best[0]:
                at = (votes[i - 1][0] + votes[i][0]) / 2 if 0 < i < len(votes) else (votes[0][0] - 1e4 if i == 0 else 1e9)
                best = ((right, half), at, "us" if us_left else "opp")
    assert best
    return (best[1], best[2]) if best[0][0] >= 0.75 * len(votes) else None


def sort_shots(shots: list[Shot], clock: list, makes: list[Make]) -> tuple[list[Shot], bool]:
    """The shots of the game itself with everything about them filled in, and whether the teams could
    be told apart by the hoop."""
    times = [c[0] for c in clock]
    live = quarters(clock, makes)
    game = [s for s in shots if any(a <= s.t <= b for a, b in live)]
    other = {"L": "R", "R": "L"}

    for s in game:
        s.live = clock_running(clock, times, s.t)
        i = bisect_left(times, s.t + 0.1)
        s.clock = next((c for _, c, _ in reversed(clock[max(0, i - 6):i]) if c is not None), None)
        near = min(makes, key=lambda m: abs(m.t - s.t) + (0 if any(a <= s.t <= b and a <= m.t <= b for a, b in live) else 1e4))
        s.period = near.period
    still = [s for s in game if s.live is False]
    for s in game:
        partner = [o for o in still if o is not s and o.hoop == s.hoop and 7 < abs(o.t - s.t) < 40]
        if s.live is False:
            s.kind = "ft" if s.line_path or partner else "dead"
        elif s.live is None and s.line_path and ((s.camera is not None and s.camera < 0.2) or any(
                o.line_path and o.hand == s.hand and 5 < abs(o.t - s.t) < 32 for o in game)):
            s.kind = "ft"
        else:
            s.kind = "fg"

    ends = hoops(game, makes)
    if ends:
        at, left = ends
        right = "opp" if left == "us" else "us"
        for s in game:
            hoop = s.hoop if s.t < at else other[s.hoop]
            s.side = left if hoop == "L" else right

    numbered = list(enumerate(makes))
    for side in ("us", "opp"):
        mine = [s for s in game if s.side in (side, None)]
        theirs = [(i, m) for i, m in numbered if m.side == side]
        # A jump of 4 or more is two scores the board showed at once
        baskets = [(i, m) for i, m in theirs if m.points != 1 for _ in range(2 if m.points > 3 else 1)]
        _match([s for s in mine if s.kind == "fg"], baskets)
        # A jump of 2 or more with no shot from the floor is free throws, when the board was read late
        taken = {s.make for s in mine if s.made}
        line = [(i, m) for i, m in theirs if m.points == 1 or (i not in taken and m.points <= 3)
                for _ in range(m.points)]
        _match([s for s in mine if s.kind == "ft"], line)
        # Now and then the scorekeeper is slow
        taken = {s.make for s in mine if s.made}
        _match([s for s in mine if s.kind == "fg" and not s.made], [x for x in baskets if x[0] not in taken], early=8)

    for s in game:
        if s.kind != "fg" or s.made:
            continue
        # The ball coming out of the net or being passed in after a basket
        if any(o.made and o.kind == "fg" and o.hoop == s.hoop and 0 < s.t - o.t < 5 for o in game):
            s.kind = "dead"
        line = [o for o in game if o.kind == "ft" and o.hoop == s.hoop and 5 < o.t - s.t < 75]
        after = next((run for d in range(6, 13, 2) if (run := clock_running(clock, times, s.t + d)) is not None), None)
        s.fouled = bool(line) and after is False
    return game, ends is not None


# ---------- rebounds ----------

LOOK_S = 0.5       # the hoops are looked at this often after a miss
AGAIN_S = 7.0      # another shot at the same hoop this soon: the offense kept the ball
SHOT_BACK_S = 12.0  # a shot at the other hoop this soon: the defense got it
RUN_S = 6.5        # the film gets to the other hoop this soon: the defense got it and ran
WALK_S, LEFT_S = 14.0, 8.5  # or it gets there later, but had left the first hoop by then


def find_rebounds(shots: list[Shot], film: Film, missed: list[Shot]) -> None:
    """Whether the offense or the defense got the ball after each miss, from what happens at the hoops
    next. `shots` is every shot found, not only the live ones. When neither is plain (the camera stays
    put after a foul or a ball out of bounds, or the film stops) it stays None."""
    order = sorted(shots, key=lambda s: s.t)
    for s in missed:
        s.rebound = None
        after = next((o for o in order if o.t - s.t > 1), None)
        wait = after.t - s.t if after else 99.0
        there, last_here, row = None, 0.0, 0
        for k in np.arange(1, 22, LOOK_S):
            f = int((s.t + k) * FPS)
            hoop = film.hoop(f, f + round(LOOK_S * FPS), least=5)
            row = row + 1 if hoop and hoop != s.hoop else 0
            if row == 2:  # one look can be a stray find
                there = k - LOOK_S
                break
            if hoop == s.hoop:
                last_here = float(k)
        if after and after.hoop == s.hoop and wait <= AGAIN_S and (there is None or wait < there + 1):
            s.rebound = "off"
        elif (there is not None and (there <= RUN_S or (there <= WALK_S and last_here <= LEFT_S))) or (
                after and after.hoop != s.hoop and wait <= SHOT_BACK_S):
            s.rebound = "def"


def clock_text(c: float | None) -> str | None:
    if c is None:
        return None
    return f"{int(c) // 60}:{int(c) % 60:02d}" if c >= 60 else f"{c:.1f}"
