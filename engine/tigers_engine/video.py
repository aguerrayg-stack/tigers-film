"""ffprobe / ffmpeg helpers. Uses Apple's hardware encoder on a Mac when it is there."""
from __future__ import annotations

import functools
import json
import platform
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".mts", ".m2ts", ".webm"}
MAX_UPLOAD_BYTES = 49 * 1024 * 1024  # Supabase Free caps a file at 50 MB


@dataclass
class Probe:
    duration_s: float | None
    width: int | None
    height: int | None
    fps: float | None


def need_ffmpeg() -> None:
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} not found. On a Mac: brew install ffmpeg")


def probe(path: Path) -> Probe:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    data = json.loads(out)
    v = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), {})
    fps = None
    if "/" in str(v.get("avg_frame_rate", "")):
        n, d = v["avg_frame_rate"].split("/")
        fps = round(float(n) / float(d), 3) if float(d) else None
    dur = data.get("format", {}).get("duration") or v.get("duration")
    return Probe(float(dur) if dur else None, v.get("width"), v.get("height"), fps)


@functools.cache
def h264_encoder() -> list[str]:
    if platform.system() == "Darwin":
        encoders = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True).stdout
        if "h264_videotoolbox" in encoders:
            return ["-c:v", "h264_videotoolbox", "-b:v", "4M", "-allow_sw", "1"]
    return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"]


def cut_clip(src: Path, start: float, end: float, out: Path, height: int = 720) -> Path:
    """Cut [start, end] into a phone-friendly H.264 MP4. Re-encodes so cuts land on the exact frame."""
    out.parent.mkdir(parents=True, exist_ok=True)
    dur = max(0.5, end - start)
    base = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{max(0.0, start):.3f}", "-i", str(src), "-t", f"{dur:.3f}",
        "-vf", f"scale=-2:'min({height},ih)'", "-pix_fmt", "yuv420p",
    ]
    tail = ["-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", str(out)]
    subprocess.run(base + h264_encoder() + tail, check=True)
    if out.stat().st_size > MAX_UPLOAD_BYTES:
        # Long clip: shrink rather than fail the upload.
        smaller = out.with_suffix(".small.mp4")
        subprocess.run(base[:-2] + ["-vf", "scale=-2:'min(480,ih)'", "-pix_fmt", "yuv420p",
                                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "30"] + tail[:-1] + [str(smaller)], check=True)
        smaller.replace(out)
    return out


def thumbnail(src: Path, at_s: float, out: Path) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{at_s:.2f}", "-i", str(src),
         "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", str(out)],
        check=True,
    )
    return out


def join(parts: list[Path], out: Path) -> Path:
    """Join game film parts (e.g. 1st and 2nd half) into one file without re-encoding.
    Falls back to re-encoding when the parts don't share a codec and size."""
    out.parent.mkdir(parents=True, exist_ok=True)
    listing = out.with_suffix(".parts.txt")
    listing.write_text("".join("file '" + str(p.resolve()).replace("'", "'\\''") + "'\n" for p in parts))
    try:
        fast = subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
             "-i", str(listing), "-c", "copy", "-movflags", "+faststart", str(out)],
        )
        if fast.returncode != 0:
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
                 "-i", str(listing)] + h264_encoder() + ["-c:a", "aac", "-movflags", "+faststart", str(out)],
                check=True,
            )
    finally:
        listing.unlink(missing_ok=True)
    return out
