/** Basketball season label for a date: Nov 2026 to Mar 2027 is "2026-27". */
export function seasonFor(date: string | Date) {
  const d = typeof date === "string" ? new Date(date + "T12:00:00") : date;
  const y = d.getFullYear();
  const start = d.getMonth() >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Today where the team plays, like 2026-12-27. The server's own clock runs on UTC, which is a day ahead in the evening. */
export function today() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** "Thu, Dec 10" for a stored date like 2026-12-10. */
export function fmtDate(date: string) {
  return new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export function fmtTime(s: number | null | undefined) {
  if (s == null) return "";
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** "7:06", "1:02:03" or "426" to seconds. */
export function parseTime(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
