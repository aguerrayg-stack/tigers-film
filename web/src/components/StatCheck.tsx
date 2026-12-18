import { checkStats, type Counts, type HudlMake } from "@/lib/statCheck";
import type { ClipEvent, StatLine } from "@/lib/types";

const fmt = (c: Counts | null, ft = true) => (c ? `${c.two} / ${c.three}${ft ? ` / ${c.ft}` : ""}` : "–");

/** Each player's confirmed made baskets next to the Tiger Tally box score and Hudl's made shots. */
export default function StatCheck({ events, stats, hudl }: { events: ClipEvent[]; stats: StatLine[]; hudl: HudlMake[] }) {
  const ours = events.filter((e) => e.side === "us" && !e.extra?.rejected);
  if (!ours.length || (!stats.length && !hudl.length)) return null;
  const rows = checkStats(events, stats, hudl);
  const open = ours.filter((e) => !e.confirmed_at).length;
  const off = rows.filter((r) => r.off.length);
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h3 className="font-semibold">Check against your stats</h3>
      <p className="text-xs text-white/60">
        Made 2s / 3s / FTs from the confirmed clips, next to the Tiger Tally box score{hudl.length ? " and Hudl (no FTs in Hudl's shot chart)" : ""}.
        {open > 0 ? ` ${open} of our baskets aren't confirmed yet, so some gaps are expected.`
          : off.length ? ` ${off.length} player${off.length === 1 ? "" : "s"} don't match: one of their baskets may be someone else's.`
          : " Everything matches."}
      </p>
      <table className="w-full max-w-xl text-sm">
        <thead className="text-xs text-white/50">
          <tr><th className="text-left font-normal">Player</th><th className="font-normal">Clips</th><th className="font-normal">Tally</th>
            {hudl.length > 0 && <th className="font-normal">Hudl</th>}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.jersey} className={r.off.length && !open ? "text-amber-300" : ""}>
              <td>#{r.jersey} {r.name}</td>
              <td className="text-center font-mono">{fmt(r.film)}</td>
              <td className={`text-center font-mono ${r.off.includes("tally") ? "font-semibold" : ""}`}>{fmt(r.tally)}</td>
              {hudl.length > 0 && <td className={`text-center font-mono ${r.off.includes("hudl") ? "font-semibold" : ""}`}>{fmt(r.hudl, false)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
