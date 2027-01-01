import type { ClipEvent } from "./types";

/** What the coach kept of a clip, in film seconds, so it still fits if the Mac cuts the clip again. */
export type Trim = { from?: number; to?: number };

/** Where a clip starts and stops playing, in seconds of the clip itself. `to` is null when it plays to the end. */
export function playRange(e: ClipEvent, trim: Trim | null | undefined = e.extra?.trim): { from: number; to: number | null } {
  const from = Math.max(0, (trim?.from ?? e.t_start_s) - e.t_start_s);
  const to = trim?.to != null ? trim.to - e.t_start_s : null;
  // The clip was cut again somewhere else: play all of it.
  if (from >= e.t_end_s - e.t_start_s || (to != null && to <= from)) return { from: 0, to: null };
  return { from, to };
}

/** Moves the film by some seconds, staying inside the part that plays. Going back from the end plays again. */
export function jump(v: HTMLVideoElement, by: number, { from, to }: { from: number; to: number | null }) {
  const end = (to ?? (v.duration || 0)) - 0.05, over = v.currentTime >= end;
  v.currentTime = Math.max(from, Math.min(end, v.currentTime + by));
  if (over && by < 0 && v.paused) void v.play().catch(() => {});
}

/** Everything saved on a clip except its trim, for when it gets cut again from another spot. */
export function withoutTrim<T extends { trim?: Trim }>(extra: T | null | undefined): Omit<T, "trim"> {
  const { trim: _t, ...rest } = (extra ?? {}) as T;
  void _t;
  return rest;
}
