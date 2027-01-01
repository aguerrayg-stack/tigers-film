"""Read who made a basket from the film: find the shooter, then the number on their jersey.

For one basket the reader looks at the 8 seconds before the scoreboard changed:
1. find the ball and the rim, and the last moment the ball was over the rim (the make),
2. follow the ball back from there to the last player who held it,
3. read the jersey number on every clear view of that player and add up the votes. In a crowd several
   players may have held it last, so each keeps a chance and picks.py weighs their numbers together.

It runs as its own process (`python -m tigers_engine.scorers jobs.json`), so a crash in the
Mac's graphics code can't take the engine down. Each basket's result is saved as it finishes,
so a restart carries on where it stopped.
"""
from __future__ import annotations

import json
import os
import platform
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable, Iterator

import cv2
import numpy as np
import onnxruntime as ort
from scipy.optimize import linear_sum_assignment

from .court import Court, feet_at, learn_court, views_at
from .gym import Gym
from .picks import READER

MODELS = Path(__file__).parent / "models"
FPS, W, H = 30, 1920, 1080
# The ball goes in this many seconds before a gym's scoreboard changes: at most, at least
RIM_EVERY = 10  # frames between looks at where the court lines put the rim
MAKE_S = (5.5, 0.4)
POSE_TOP = 216  # nobody on the court is above this line, so the pose model skips it
STRIPES = 24  # a referee's shirt changes this much from one pixel to the next; jerseys measured under 21
NUMBERS = ["00", *map(str, range(56))]
BALL, RIM = 0, 1


# ---------- models ----------

class Models:
    def __init__(self, coreml: bool = False):
        self.coreml = coreml
        self.ball, self.pose = self._load("ball"), self._load("pose")
        self.numbers = self._load("numbers", coreml=False)  # small, and its batch size changes

    def _load(self, name: str, coreml: bool | None = None) -> ort.InferenceSession:
        providers: list = ["CPUExecutionProvider"]
        if self.coreml if coreml is None else coreml:
            providers.insert(0, ("CoreMLExecutionProvider", {"ModelFormat": "MLProgram", "MLComputeUnits": "ALL"}))
        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        return ort.InferenceSession(str(MODELS / f"{name}.onnx"), opts, providers=providers)

    @staticmethod
    def _run(net: ort.InferenceSession, im: np.ndarray) -> np.ndarray:
        x = im[..., ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255
        return net.run(None, {net.get_inputs()[0].name: x})[0][0].T

    def ball_and_rim(self, im: np.ndarray) -> list[list[float]]:
        """[x0, y0, x1, y1, confidence, BALL or RIM] for each find."""
        out = self._run(self.ball, cv2.copyMakeBorder(im, 4, 4, 0, 0, cv2.BORDER_CONSTANT, value=(114, 114, 114)))
        cls = out[:, 4:6].argmax(1)
        boxes, conf, keep = _nms(out[:, :4], out[:, 4:6].max(1), 0.08, cls)
        return [[b[0], b[1] - 4, b[2], b[3] - 4, float(c), int(cls[i])] for b, c, i in zip(boxes, conf, keep)]

    def players(self, im: np.ndarray) -> list[dict]:
        """Each person's box and 17 body points (x, y, confidence)."""
        out = self._run(self.pose, im[POSE_TOP:])
        boxes, _, keep = _nms(out[:, :4], out[:, 4], 0.3)
        people = []
        for b, i in zip(boxes, keep):
            pts = out[i, 5:].reshape(17, 3).copy()
            pts[:, 1] += POSE_TOP
            people.append({"b": [b[0], b[1] + POSE_TOP, b[2], b[3] + POSE_TOP], "k": pts.tolist()})
        return people

    def read_numbers(self, crops: list[np.ndarray]) -> np.ndarray:
        """Per crop: chance a number shows, 11 tens digits (last = none), 10 ones digits."""
        out = [np.zeros((0, 22), np.float32)]
        for i in range(0, len(crops), 64):
            x = np.stack(crops[i:i + 64])[..., ::-1].transpose(0, 3, 1, 2).astype(np.float32) / 255
            out.append(self.numbers.run(None, {"images": x})[0])
        return np.vstack(out)


def _nms(cxcywh: np.ndarray, conf: np.ndarray, min_conf: float, cls: np.ndarray | None = None):
    idx = np.where(conf > min_conf)[0]
    if not len(idx):
        return [], [], []
    c = cxcywh[idx].astype(np.float64)
    xywh = np.column_stack([c[:, 0] - c[:, 2] / 2, c[:, 1] - c[:, 3] / 2, c[:, 2], c[:, 3]])
    apart = xywh.copy()
    if cls is not None:
        apart[:, 0] += cls[idx] * 8000  # different things never suppress each other
    keep = np.array(cv2.dnn.NMSBoxes(apart.tolist(), conf[idx].astype(float).tolist(), min_conf, 0.7)).flatten()[:300]
    boxes = [[max(0.0, x), max(0.0, y), min(float(W), x + w), y + h] for x, y, w, h in xywh[keep].tolist()]
    return boxes, conf[idx][keep].tolist(), idx[keep].tolist()


# ---------- frames ----------

def film_frames(film: Path, start: float, dur: float) -> Iterator[np.ndarray]:
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error"]
    if platform.system() == "Darwin":
        cmd += ["-hwaccel", "videotoolbox"]
    cmd += ["-ss", f"{start:.3f}", "-i", str(film), "-t", f"{dur:.3f}", "-an",
            "-vf", f"fps={FPS},scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:"]
    size = W * H * 3
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    assert proc.stdout
    try:
        while len(buf := proc.stdout.read(size)) == size:
            yield np.frombuffer(buf, np.uint8).reshape(H, W, 3)
    finally:
        proc.stdout.close()
        proc.wait()


def still(film: Path, t: float) -> np.ndarray | None:
    frames = list(film_frames(film, t, 1.2 / FPS))
    return frames[0].copy() if frames else None


# ---------- players: shirt color, number crops, tracks ----------

def _is_white(e: dict) -> bool:
    return e["v"] > 118 and e["s"] < 90


def _number_crop(im: np.ndarray, k: list, size: int = 96) -> np.ndarray | None:
    """Square around the chest or back, or None when the body points aren't clear."""
    ls, rs, lh, rh = k[5], k[6], k[11], k[12]
    if min(ls[2], rs[2]) < 0.5 or min(lh[2], rh[2]) < 0.4:
        return None
    top, bot = (ls[1] + rs[1]) / 2, (lh[1] + rh[1]) / 2
    h = bot - top
    if h < 25:
        return None
    cx, cy, r = (ls[0] + rs[0] + lh[0] + rh[0]) / 4, (top + bot) / 2 - 0.08 * h, 0.62 * h
    x0, y0, x1, y1 = (int(round(v)) for v in (cx - r, cy - r, cx + r, cy + r))
    p = max(0, -x0, -y0, x1 - im.shape[1], y1 - im.shape[0])
    if p:
        im = cv2.copyMakeBorder(im, p, p, p, p, cv2.BORDER_REPLICATE)
        x0, y0, x1, y1 = x0 + p, y0 + p, x1 + p, y1 + p
    return cv2.resize(im[y0:y1, x0:x1], (size, size), interpolation=cv2.INTER_CUBIC)


def _describe(im: np.ndarray, person: dict, crops: list[np.ndarray]) -> dict | None:
    b, k = person["b"], person["k"]
    w, h = b[2] - b[0], b[3] - b[1]
    if h < 60:
        return None
    body = [k[j] for j in (5, 6, 11, 12)]
    if min(p[2] for p in body) > 0.3:
        x = float(np.mean([p[0] for p in body]))
        top, bot = (body[0][1] + body[1][1]) / 2, (body[2][1] + body[3][1]) / 2
        half = max(6, 0.22 * (bot - top))
        x0, x1, y0, y1 = x - half, x + half, top + 0.1 * (bot - top), bot - 0.1 * (bot - top)
    else:
        x0, x1, y0, y1 = b[0] + 0.35 * w, b[0] + 0.65 * w, b[1] + 0.22 * h, b[1] + 0.42 * h
    shirt = im[int(max(0, y0)):int(max(y0 + 4, y1)), int(max(0, x0)):int(max(x0 + 4, x1))]
    e = {"b": b, "v": 0.0, "s": 0.0, "i": -1, "k": [k[9], k[10]], "sh": (k[5][1] + k[6][1]) / 2, "z": 0.0}
    if shirt.size:
        hsv = cv2.cvtColor(shirt, cv2.COLOR_BGR2HSV).reshape(-1, 3)
        e["v"], e["s"] = float(np.median(hsv[:, 2])), float(np.median(hsv[:, 1]))
    crop = _number_crop(im, k)
    if crop is not None:
        e["i"] = len(crops)
        crops.append(crop)
        e["z"] = float(np.abs(np.diff(crop[25:75, 28:68].mean(2), axis=1)).mean())
    return e


def _tracks(frames: list[tuple[int, list[dict]]]) -> list[dict]:
    """Everyone on the court but the referees, each followed from frame to frame."""
    tracks = _join(_follow(frames), [f for f, _ in frames])
    return [t for t in tracks if np.median([e.get("z", 0.0) for e in t["e"] if e["i"] >= 0] or [0.0]) < STRIPES]


def _middle(e: dict) -> np.ndarray:
    return np.array([(e["b"][0] + e["b"][2]) / 2, (e["b"][1] + e["b"][3]) / 2])


def _join(tracks: list[dict], frames: list[int]) -> list[dict]:
    """Put a player's track back together where it broke in a jump or a crowd."""
    at: dict[int, dict[int, np.ndarray]] = {}
    for i, t in enumerate(tracks):
        for f, e in zip(t["f"], t["e"]):
            at.setdefault(f, {})[i] = _middle(e)
    camera, moved, before = {}, np.zeros(2), {}
    for f in sorted(frames):  # how far the camera has turned: what all players seem to move by together
        now = at.get(f, {})
        steps = [now[i] - before[i] for i in now if i in before]
        if len(steps) >= 3:
            moved = moved + np.median(steps, axis=0)
        before = now or before
        camera[f] = moved
    white = [np.mean([_is_white(e) for e in t["e"]]) > 0.5 for t in tracks]

    def spot(t: dict, j: int) -> tuple[np.ndarray, float]:
        return _middle(t["e"][j]) - camera[t["f"][j]], t["e"][j]["b"][3] - t["e"][j]["b"][1]

    links = []
    for i, a in enumerate(tracks):
        back = min(len(a["f"]) - 1, 4)
        end, tall = spot(a, -1)
        speed = (end - spot(a, -1 - back)[0]) / max(1, a["f"][-1] - a["f"][-1 - back])
        for j, b in enumerate(tracks):
            gap = b["f"][0] - a["f"][-1]
            if not 0 < gap <= 15 or white[i] != white[j]:
                continue
            start, tall2 = spot(b, 0)
            off = min(np.linalg.norm(start - end), np.linalg.norm(start - end - speed * gap)) / max(tall, tall2)
            grew = max(tall, tall2) / min(tall, tall2)
            if off < 0.45 + 0.03 * gap and grew < 1.6:
                links.append((off + 0.02 * gap + 0.3 * (grew - 1), i, j))
    after: dict[int, int] = {}
    joined: set[int] = set()
    for _, i, j in sorted(links):
        if i not in after and j not in joined:
            after[i] = j
            joined.add(j)
    out = []
    for i in range(len(tracks)):
        if i in joined:
            continue
        t: dict = {"f": [], "e": []}
        k: int | None = i
        while k is not None:
            t["f"] += tracks[k]["f"]
            t["e"] += tracks[k]["e"]
            k = after.get(k)
        t["w"] = float(np.mean([_is_white(e) for e in t["e"]]))
        out.append(t)
    return out


def _follow(frames: list[tuple[int, list[dict]]]) -> list[dict]:
    """Join each player's boxes from frame to frame, allowing for the camera panning."""
    def centers(es: list[dict]) -> np.ndarray:
        return np.array([((e["b"][0] + e["b"][2]) / 2, (e["b"][1] + e["b"][3]) / 2) for e in es])

    def height(e: dict) -> float:
        return e["b"][3] - e["b"][1]

    tracks: list[dict] = []
    active: list[dict] = []
    for f, es in frames:
        active = [t for t in active if f - t["f"][-1] <= 15]
        pairs: list[tuple[int, int]] = []
        if active and es:
            a, b = centers([t["e"][-1] for t in active]), centers(es)
            wrong_team = np.array([[(t["w"] > 0.5) != _is_white(e) for e in es] for t in active])
            pan = np.zeros(2)
            for it in range(3):
                d = np.linalg.norm(a[:, None] + pan - b[None], axis=2) + 150 * wrong_team
                r, c = linear_sum_assignment(np.minimum(d, 260))
                near = [(i, j) for i, j in zip(r, c) if d[i, j] < (260 if it == 0 else 120)]
                if near:
                    pan = np.median([b[j] - a[i] for i, j in near], axis=0)
            d = d + 0.25 * np.array([[abs(height(t["e"][-1]) - height(e)) for e in es] for t in active])
            r, c = linear_sum_assignment(np.minimum(d, 75))
            pairs = [(i, j) for i, j in zip(r, c) if d[i, j] < 75]
        used = set()
        for i, j in pairs:
            t = active[i]
            t["e"].append(es[j])
            t["f"].append(f)
            t["w"] = 0.85 * t["w"] + 0.15 * _is_white(es[j])
            used.add(j)
        for j, e in enumerate(es):
            if j not in used:
                t = {"f": [f], "e": [e], "w": float(_is_white(e))}
                active.append(t)
                tracks.append(t)
    return tracks


# ---------- the shot ----------

def _rims(finds: dict[int, list]) -> Callable[[int], list[float]] | None:
    """Where the rim is in any frame (middle x, top, width, height), or None when it was hardly seen."""
    rim = {}
    for f, bs in finds.items():
        rims = [b for b in bs if b[5] == RIM and b[4] > 0.3]
        if rims:
            b = max(rims, key=lambda q: q[4])
            rim[f] = ((b[0] + b[2]) / 2, b[1], b[2] - b[0], b[3] - b[1])
    if len(rim) < 5:
        return None
    rf = sorted(rim)
    known = np.array([rim[f] for f in rf])

    def rim_at(f: int) -> list[float]:
        return [float(np.interp(f, rf, known[:, i])) for i in range(4)]
    return rim_at


def only_real_rims(finds: dict[int, list], court_rims: dict[int, list[float]]) -> None:
    """Take out rims that aren't where the court lines say the basket is: gyms have more along the sides."""
    known = sorted(court_rims)
    for f, bs in finds.items():
        near = min(known, key=lambda k: abs(k - f), default=None)
        if near is None or abs(near - f) > RIM_EVERY:
            continue
        rim = [float(np.interp(f, known, [court_rims[k][i] for k in known])) for i in range(4)]
        wide = rim[2] - rim[0]
        finds[f] = [b for b in bs if b[5] != RIM or
                    (abs(b[0] + b[2] - rim[0] - rim[2]) / 2 < wide and abs(b[1] - rim[1]) < 1.2 * wide)]


def add_court_rims(finds: dict[int, list], court_rims: dict[int, list[float]]) -> None:
    """The court lines say where the rim is even when it blends into the wall."""
    for f, rim in court_rims.items():
        finds[f] = [b for b in finds.get(f, []) if b[5] != RIM] + [[*rim, 0.9, RIM]]


def _ball_path(finds: dict[int, list], first: int, last: int) -> tuple[int, list] | None:
    """The last frame from `first` to `last` with the ball over the rim, and the ball's path back from there."""
    rim_at = _rims(finds)
    if not rim_at:
        return None
    balls = {f: [b for b in bs if b[5] == BALL and b[4] > 0.1] for f, bs in sorted(finds.items())}
    make = None
    for reach, min_conf in ((0.6, 0.5), (1.0, 0.4)):
        for f, bs in balls.items():
            if first <= f <= last:
                x, y, w, h = rim_at(f)
                for b in bs:
                    u, v = ((b[0] + b[2]) / 2 - x) / w, ((b[1] + b[3]) / 2 - y) / h
                    if abs(u) < reach and -1.3 < v < 0.18 and b[4] > min_conf:
                        make = f
        if make is not None:
            break
    return None if make is None else (make, _path_back(balls, rim_at, make))


def _path_back(balls: dict[int, list], rim_at: Callable[[int], list[float]], make: int, reach: float = 1.7) -> list:
    """The ball's path back from the hoop, starting in frame `make` within `reach` rims of it."""
    # Ball finds before the make, measured from the rim so camera moves cancel out.
    pts = []
    for f, bs in balls.items():
        if make - 150 <= f <= make:
            x, y, _, _ = rim_at(f)
            pts += [(f, (b[0] + b[2]) / 2 - x, (b[1] + b[3]) / 2 - y, b[4], b) for b in bs if b[4] > 0.25]
    if not pts:
        return []
    seen = len({p[0] for p in pts})
    xy = np.array([p[1:3] for p in pts])
    # Something ball-like that never moves (a ball on a rack, a logo) isn't the ball in play.
    still = [len({pts[j][0] for j in np.where(np.abs(xy - xy[i]).max(1) < 9)[0]}) > 0.35 * max(seen, 20)
             for i in range(len(pts))]
    _, _, rw, rh = rim_at(make)
    best, prev = [-9.0] * len(pts), [-1] * len(pts)
    ends = {i for i, p in enumerate(pts) if p[0] == make and abs(p[1]) < reach * rw and abs(p[2]) < reach * rh}
    for i in sorted(range(len(pts)), key=lambda q: -pts[q][0]):
        if i in ends:
            best[i] = pts[i][3]
            continue
        if still[i]:
            continue
        for j in range(len(pts)):
            dt = pts[j][0] - pts[i][0]
            if best[j] > 0 and 0 < dt <= 36:
                ds = float(np.hypot(pts[i][1] - pts[j][1], pts[i][2] - pts[j][2]))
                if ds <= 30 + 42 * dt:
                    q = best[j] + pts[i][3] - 0.035 * (dt - 2) - 0.35 * max(0.0, ds / dt - 25) / 25 - 0.1
                    if q > best[i] and q > 0:
                        best[i], prev[i] = q, j
    path = []
    if ends:
        i = int(np.argmax(best))
        while i >= 0:
            path.append((pts[i][0], pts[i][4]))
            i = prev[i]
    return path


# ---------- hoops the model can't see ----------
# A white net in front of a light floor can hide a rim from the model for most of a game. The hoop
# and its backboard look the same all night, so one good look at each finds it the rest of the time.

HOOP_TOP = 560  # a hoop is never lower in the picture than this
HOOP_EVERY = 3  # look for a hidden hoop in every third picture
HOOP_SAME = 0.65  # in Hanna, the same hoop matched at 0.67 or more and other things at 0.45 or less
HOOP_RED = 0.02  # a real rim measured 0.025 or more in two gyms, a pole and a bare wall 0
ZOOMS = (0.8, 0.9, 1.0, 1.1, 1.2, 1.35)


def _shrink(im: np.ndarray) -> np.ndarray:
    """The top of the picture in gray at half size, with room at the sides for a hoop that is cut off."""
    small = cv2.resize(cv2.cvtColor(im[:HOOP_TOP], cv2.COLOR_BGR2GRAY), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    return cv2.copyMakeBorder(small, 0, 0, 60, 60, cv2.BORDER_REPLICATE)


def hoop_look(top: np.ndarray, rim: list[float]) -> dict | None:
    """What a hoop looks like in a picture from _shrink, cut out around a rim the model found."""
    x, y, w = (rim[0] + rim[2]) / 4 + 60, rim[1] / 2, (rim[2] - rim[0]) / 2
    x0, x1, y0, y1 = (round(v) for v in (x - 2.7 * w, x + 2.7 * w, y - 1.8 * w, y + 1.6 * w))
    if w < 8 or y0 < 0 or x0 < 0 or x1 > top.shape[1] or y1 > top.shape[0]:
        return None
    return {"im": top[y0:y1, x0:x1], "x": x - x0, "y": y - y0, "w": w, "h": (rim[3] - rim[1]) / 2}


def match_hoop(top: np.ndarray, hoops: list[dict]) -> list[float] | None:
    """Where one of these hoops is in a picture from _shrink, as a rim find."""
    best, found = HOOP_SAME, None
    for h in hoops:
        for z in ZOOMS:
            look = cv2.resize(h["im"], None, fx=z, fy=z)
            if look.shape[0] > top.shape[0] or look.shape[1] > top.shape[1]:  # at the side of the picture
                continue
            _, v, _, (px, py) = cv2.minMaxLoc(cv2.matchTemplate(top, look, cv2.TM_CCOEFF_NORMED))
            if v > best:
                x, y = 2 * (px + h["x"] * z - 60), 2 * (py + h["y"] * z)
                best, found = v, [x - h["w"] * z, y, x + h["w"] * z, y + 2 * h["h"] * z, float(v), RIM]
    return found


def _rim_finds(finder, im: np.ndarray) -> list[list[float]]:
    """Every place the model thinks it might see a rim, faint ones too. Extra light helps with a pale net."""
    rim = finder.find_rim(im, finder.whole(im))
    if rim:
        return [rim]
    bright = np.clip(im * 1.5, 0, 255).astype(np.uint8)
    return [b for pic in (im, bright) for x in (0, 427, 853, 1280) for b in finder.around(pic, x, 0)
            if b[5] == RIM and b[1] < HOOP_TOP]


def _red(im: np.ndarray, rim: list[float]) -> float:
    """Share of red and orange around the top of a rim. A real one is painted; a pole or a wall isn't."""
    w = rim[2] - rim[0]
    x0, x1 = int(max(0, rim[0] - 0.5 * w)), int(rim[2] + 0.5 * w)
    y0, y1 = int(max(0, rim[1] - 0.25 * w)), int(rim[1] + 0.45 * w)
    if min(im[y0:y1, x0:x1].shape[:2]) < 2:
        return 0.0
    h, s, v = cv2.split(cv2.cvtColor(im[y0:y1, x0:x1], cv2.COLOR_BGR2HSV))
    return float((((h < 14) | (h > 170)) & (s > 130) & (v > 90)).mean())


def learn_hoops(film: Path, times: list[float], most: int = 6, tries: int = 16) -> list[dict]:
    """Looks at the hoops in this film: up to `most` that don't resemble each other."""
    from .shots import Finder  # it uses this module too
    finder, stills = Finder(threads=4), []
    for n, t in enumerate(times):
        for s in (5, 3.5, 2):
            im = next(film_frames(film, max(0.0, t - s), 0.05), None)
            if im is not None:
                stills.append((n, _shrink(im), [b for b in _rim_finds(finder, im) if _red(im, b) >= HOOP_RED]))

    def at(rim: list[float] | None, finds: list[list[float]]) -> bool:
        return rim is not None and any(abs(rim[0] + rim[2] - b[0] - b[2]) < 50 and abs(rim[1] - b[1]) < 25 for b in finds)

    kept: list[dict] = []
    maybe = sorted(((b[4], n, i) for i, (_, _, finds) in enumerate(stills) for n, b in enumerate(finds)), reverse=True)
    for _, n, i in maybe:
        if len(kept) == most or not tries:
            break
        _, top, finds = stills[i]
        look = hoop_look(top, finds[n])
        if not look or (kept and at(match_hoop(top, kept), [finds[n]])):
            continue
        tries -= 1
        # One faint find proves nothing. A real hoop is where the model has a hunch in several baskets.
        if len({k for k, t, f in stills if f and at(match_hoop(t, [look]), f)}) >= min(3, len(times)):
            kept.append(look)
    return _one_at_a_time(kept, [(top, finds) for _, top, finds in stills], at)


def _one_at_a_time(looks: list[dict], stills: list[tuple[np.ndarray, list]], at: Callable) -> list[dict]:
    """Throw out things that aren't hoops, like a dark poster on a white wall. The two hoops are never in
    the same picture, so when two looks turn up in different places at once, one is wrong: the one the
    model has a hunch about less often."""
    seen = [[match_hoop(top, [look]) for top, _ in stills] for look in looks]

    def trust(i: int) -> float:
        hits = [at(rim, finds) for rim, (_, finds) in zip(seen[i], stills) if rim]
        return sum(hits) / max(1, len(hits))

    def clash(i: int, j: int) -> bool:
        both = [(a, b) for a, b in zip(seen[i], seen[j]) if a and b]
        apart = sum(abs(a[0] + a[2] - b[0] - b[2]) > 160 or abs(a[1] - b[1]) > 80 for a, b in both)
        return apart >= 3 and apart > 0.2 * min(sum(r is not None for r in seen[i]), sum(r is not None for r in seen[j]))

    good: list[int] = []
    for i in sorted(range(len(looks)), key=trust, reverse=True):
        if not any(clash(i, j) for j in good):
            good.append(i)
    return [looks[i] for i in sorted(good)]


# What tells the shooter from everyone else near the ball, and how much each counts. Fitted on made
# baskets from five games, and checked on each game with weights from the other four.
WEIGHTS = np.array([-0.45, -0.46, -1.01, 0.79, 0.2, 0.89, 0.99, 0.95, 0.13])


def shooters(make: int, path: list, tracks: list[dict], white: bool) -> list[tuple[float, int, dict]]:
    """Everyone in that color who may have taken the shot, likeliest first: (chance, when he let go, track)."""
    held: dict[int, list] = {}
    for f, b in path:
        if not make - 110 <= f <= make:
            continue
        cx, cy, d = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, max(b[2] - b[0], b[3] - b[1], 14)
        near = []
        for ti, t in enumerate(tracks):
            j = int(np.argmin([abs(a - f) for a in t["f"]]))
            e = t["e"][j]
            if abs(t["f"][j] - f) > 2 or (t["w"] > 0.5 or _is_white(e)) != white:
                continue
            x0, y0, x1, y1 = e["b"]
            w, h = x1 - x0, y1 - y0
            hands = min([float(np.hypot(p[0] - cx, p[1] - cy)) for p in e["k"] if p[2] > 0.25] or [999.0]) / d
            on_body = x0 - 0.2 * w < cx < x1 + 0.2 * w and y0 - 0.22 * h < cy < y0 + 0.45 * h
            if hands < 1.7 or on_body:
                arms = max([(e["sh"] - p[1]) / h for p in e["k"] if p[2] > 0.25] or [0.0])
                near.append((ti, hands, on_body, (e["sh"] - cy) / h, arms))
        for ti, hands, on_body, above, arms in near:
            held.setdefault(ti, []).append((f, hands, on_body, above, arms, hands == min(n[1] for n in near)))
    if not held:
        return []
    last = max(q[0] for h in held.values() for q in h)
    grip = {ti: sum((2 - min(m, 1.9 if on else 9.0)) * float(np.exp(-(last - f) / 30)) for f, m, on, *_ in h if last - f <= 45)
            for ti, h in held.items()}
    most = max(grip.values()) or 1.0
    ids, let_go, score = list(held), [], []
    for ti in ids:
        h = held[ti]
        end = max(q[0] for q in h)
        late = [q for q in h if end - q[0] <= 10]
        let_go.append(end)
        score.append(float(WEIGHTS @ np.array([
            min((last - end) / 30, 3),  # someone else had it after him
            (make - end) / 30,  # long before it went in
            min(min(q[1] for q in late), 3),  # ball far from his hands
            min(sum(end - q[0] <= 45 for q in h), 30) / 30,  # had it for a while
            len(h) / max(1, len(path)),
            np.clip(max(q[3] for q in late), -0.5, 1),  # ball above his shoulders
            np.clip(max(q[4] for q in late), -0.5, 0.8),  # arms up
            grip[ti] / most,
            np.mean([q[5] for q in late]),  # nobody closer to it
        ])))
    chance = np.exp(np.array(score) - max(score))
    chance /= chance.sum()
    return sorted(((float(p), f, tracks[ti]) for p, f, ti in zip(chance, let_go, ids)), key=lambda q: -q[0])


def _shooter(make: int, path: list, tracks: list[dict], white: bool) -> tuple[int, dict] | None:
    """The likeliest shooter in that color, and when he let go."""
    found = shooters(make, path, tracks, white)
    return found[0][1:] if found else None


def _votes(track: dict, at: int, reads: np.ndarray) -> dict[str, float]:
    """Votes per number. Clear reads, and reads close to the shot, count far more than guesses."""
    out = dict.fromkeys(NUMBERS, 0.0)
    for f, e in zip(track["f"], track["e"]):
        if e["i"] < 0 or reads[e["i"]][0] < 0.1:
            continue
        p = reads[e["i"]]
        near = float(np.exp(-abs(f - at) / 90))
        for z in NUMBERS:
            tens = 10 if len(z) == 1 else int(z[0])
            out[z] += near * float(p[0]) * float(p[1 + tens] * p[12 + int(z[-1])]) ** 3
    return {z: round(v, 3) for z, v in out.items() if v > 0.01}


def _feet(track: dict, at: int) -> list[float]:
    """The bottom middle of him in the picture when he let go."""
    x0, _, x1, y1 = track["e"][int(np.argmin([abs(f - at) for f in track["f"]]))]["b"]
    return [round(float(x0 + x1) / 2, 1), round(float(y1), 1)]


def place(film: Path, start: float, read: dict, court: Court | None) -> dict:
    """Add where on the court each possible shooter stood, in feet, to what the reader saw."""
    if not court or not court.ends:
        return read
    view = views_at(lambda f: still(film, start + f / FPS), court)
    for color in ("white", "dark"):
        for m in (read.get(color) or {}).get("maybe", []):
            if m["chance"] >= 0.1 and (v := view(m["let_go"])) is not None:
                m["spot"] = feet_at(v, *m["feet"])
    return read


def name_shooter(make: int, path: list, tracks: list[dict], white: bool, reads: np.ndarray, start: float) -> dict | None:
    """What picks.py needs to name the shooter in that color. `start` is the film time of frame 0."""
    found = shooters(make, path, tracks, white)
    if not found:
        return None
    maybe = [{"chance": round(p, 3), "votes": _votes(t, f, reads), "let_go": f, "feet": _feet(t, f)} for p, f, t in found if p >= 0.02]
    # Who held it last says which team scored, even when another player is the likelier shooter.
    return {"let_go": round(start + max(f for _, f, _ in found) / FPS, 2), "votes": maybe[0]["votes"], "maybe": maybe}


def read_basket(models: Models, film: Path, t_event: float, between: list[float] | None = None,
                hoops: list[dict] | None = None, court: Court | None = None) -> dict:
    """What the film shows for one basket, for a shooter in white and one in dark. `t_event` is when the
    scoreboard changed; `between` says when the ball can have gone in, if that isn't just before."""
    lo, hi = between or (t_event - MAKE_S[0], t_event - MAKE_S[1])
    start = max(0.0, lo - 2.5)
    first, last = round((lo - start) * FPS), round((hi - start) * FPS)
    finds: dict[int, list] = {}
    people: list[tuple[int, list[dict]]] = []
    crops: list[np.ndarray] = []
    tops: dict[int, np.ndarray] = {}
    court_rims: dict[int, list[float]] = {}
    for i, im in enumerate(film_frames(film, start, hi - start + 0.8)):
        near = first - 40 <= i <= last + 2
        if near:
            finds[i] = models.ball_and_rim(im)
            if hoops and i % HOOP_EVERY == 0:
                tops[i] = _shrink(im)
            if court and court.ends and i % RIM_EVERY == 0 and (rim := court.rim(im)):
                court_rims[i] = rim
        if i % 5 == 0 or (near and i % 5 == 2):
            people.append((i, [e for p in models.players(im) if (e := _describe(im, p, crops))]))
    out: dict = {"reader": READER, "t": t_event, "white": None, "dark": None}
    only_real_rims(finds, court_rims)
    shot = _ball_path(finds, first, last)
    if not shot and court_rims:
        add_court_rims(finds, court_rims)
        out["hoop_matched"] = len(court_rims)
        shot = _ball_path(finds, first, last)
    if not shot and hoops:
        seen = {f: rim for f, top in tops.items() if (rim := match_hoop(top, hoops))}
        for f, rim in seen.items():
            finds[f] = [b for b in finds[f] if b[5] != RIM] + [rim]
        out["hoop_matched"] = len(seen)
        shot = _ball_path(finds, first, last)
    if not shot:
        return out
    make, path = shot
    out["make"] = round(start + make / FPS, 2)
    tracks = _tracks(people)
    reads = models.read_numbers(crops)
    for color in ("white", "dark"):
        out[color] = name_shooter(make, path, tracks, color == "white", reads, start)
    return place(film, start, out, court)


# ---------- running it ----------

def coreml_ok(film: Path, t: float) -> bool:
    """Whether the Mac's graphics chip gives the same answers as the processor, and faster."""
    if "CoreMLExecutionProvider" not in ort.get_available_providers():
        return False
    im = next(film_frames(film, t, 0.2), None)
    if im is None:
        return False
    cpu, gpu = Models(), Models(coreml=True)
    took = []
    for m in (cpu, gpu):
        m.ball_and_rim(im), m.players(im)  # the first run includes setup time
        t0 = time.time()
        ball, people = m.ball_and_rim(im), m.players(im)
        took.append((time.time() - t0, [b[:4] for b in ball if b[4] > 0.3] + [p["b"] for p in people]))
    (a_s, a), (b_s, b) = took
    same = sum(any(max(abs(p - q) for p, q in zip(x, y)) < 6 for y in b) for x in a)
    print(f"processor {a_s:.2f} s, graphics chip {b_s:.2f} s a frame, {same} of {len(a)} finds agree", flush=True)
    return bool(a) and same >= 0.9 * len(a) and len(b) <= 1.15 * len(a) + 1 and b_s < a_s


def _court(models: Models, film: Path, times: list[float], hoops: list[dict] | Gym | None, log: Callable[[str], None]) -> Court | None:
    """The court, from frames just before baskets. Zones are extra: no court, no harm."""
    def rims(im: np.ndarray) -> list[list[float]]:
        found = [b[:5] for b in models.ball_and_rim(im) if b[5] == RIM]
        if hoops and not any(b[4] > 0.4 for b in found):  # the model can miss the same hoop all game
            known = match_hoop(_shrink(im), hoops) if isinstance(hoops, list) else hoops.rim(im)
            if known:
                found.append([*known[:4], max(0.5, known[4])])
        return found

    def people(im: np.ndarray) -> list[tuple[float, float]]:
        return [((p["b"][0] + p["b"][2]) / 2, p["b"][3]) for p in models.players(im)]

    try:
        some = times[:: max(1, -(-len(times) // 36))]
        return learn_court([im for t in some if (im := still(film, max(0.0, t - 2.5))) is not None], rims, log, people)
    except Exception as e:  # noqa: BLE001
        log(f"couldn't find the court lines: {e}")
        return None


def main(argv: list[str], log: Callable[[str], None] = lambda s: print(s, flush=True)) -> None:
    job = json.loads(Path(argv[0]).read_text())
    film = Path(job["film"])
    if job.get("check_coreml"):
        ok = coreml_ok(film, float(job["check_coreml"]))
        Path(job["answer"]).write_text(json.dumps({"coreml": ok}))
        return
    from .rebounders import read_rebound  # these use this module too
    from .shooters import read_shot
    models = Models(coreml=bool(job.get("coreml")))
    left = any(not Path(b["out"]).exists() and not b.get("rebound") for b in job["baskets"])
    gym = None
    if job.get("gym") and left and Path(job["gym"]).exists():  # what the shot finder learned about this gym
        gym = Gym.load(Path(job["gym"]), lambda t: next(film_frames(film, t, 0.05), None))
        gym = gym if len({k.hoop for k in gym.known}) == 2 else None
    hoops = learn_hoops(film, job.get("makes") or [float(b["t"]) for b in job["baskets"]]) if left and not gym else []
    log("learned the gym around both hoops" if gym else f"learned {len(hoops)} looks at the hoops from {len(job.get('makes') or job['baskets'])} baskets")
    court = _court(models, film, job.get("makes") or [float(b["t"]) for b in job["baskets"]], gym or hoops, log) if left else None
    for b in job["baskets"]:
        out = Path(b["out"])
        if out.exists():
            continue
        t0 = time.time()
        if b.get("rebound"):
            r = read_rebound(models, film, float(b["t"]), b.get("rim"))
        elif b.get("miss"):
            r = read_shot(models, film, float(b["t"]), gym or hoops, court)
        else:
            r = read_basket(models, film, float(b["t"]), b.get("between"), hoops, court)
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(r))
        os.replace(tmp, out)
        log(f"read the {'rebound' if b.get('rebound') else 'miss' if b.get('miss') else 'basket'} at {b['t']} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1:])
