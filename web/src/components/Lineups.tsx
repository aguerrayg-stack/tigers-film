import type { TallyReport } from "@/lib/tally";

/** Lineup review from the Tiger Tally postgame report, as the Tally computed it. */
export default function Lineups({ report }: { report: TallyReport | null }) {
  const sec = report?.sections?.["LINEUP REVIEW"];
  const rows = (sec?.rows ?? []).filter((r) => r.MIN && r.MIN !== "0:00");
  if (!rows.length) return null;
  const pm = (r: Record<string, string>) => Number(r["+/-"] ?? r["'+/-"] ?? 0);
  return (
    <section className="card overflow-x-auto">
      <h2 className="mb-3 text-lg font-semibold">Lineups <span className="muted">(Tiger Tally)</span></h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-white/60">
          <tr><th className="py-1">Unit</th><th className="px-2 text-right">MIN</th><th className="px-2 text-right">PF</th><th className="px-2 text-right">PA</th><th className="px-2 text-right">+/-</th><th className="px-2 text-right">TO</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              <td className="py-1">{r.Unit}</td>
              <td className="px-2 text-right font-mono">{r.MIN}</td>
              <td className="px-2 text-right font-mono">{r.PF}</td>
              <td className="px-2 text-right font-mono">{r.PA}</td>
              <td className={`px-2 text-right font-mono ${pm(r) > 0 ? "text-emerald-400" : pm(r) < 0 ? "text-red-400" : ""}`}>{pm(r) > 0 ? `+${pm(r)}` : pm(r)}</td>
              <td className="px-2 text-right font-mono">{r.TO}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
