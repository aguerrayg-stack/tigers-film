import type { Game, StatLine } from "@/lib/types";

const pct = (m: number | null, a: number | null) => (a ? `${Math.round(((m ?? 0) / a) * 100)}%` : "");
const ma = (m: number | null, a: number | null) => (a == null && m == null ? "" : `${m ?? 0}-${a ?? 0}`);

function Table({ title, rows }: { title: string; rows: StatLine[] }) {
  const lines = rows.filter((r) => !r.is_team_total);
  const players = (lines.length ? lines : rows).sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0));
  const sum = (k: keyof StatLine) => players.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const has = (k: keyof StatLine) => players.some((r) => r[k] != null);
  const cols: [string, (r: StatLine) => string | number | null, keyof StatLine | null][] = [
    ["PTS", (r) => r.pts, "pts"],
    ["FG", (r) => ma(r.fgm, r.fga), "fga"],
    ["3P", (r) => ma(r.fg3m, r.fg3a), "fg3a"],
    ["FT", (r) => ma(r.ftm, r.fta), "fta"],
    ["OR", (r) => r.oreb, "oreb"], ["DR", (r) => r.dreb, "dreb"], ["REB", (r) => r.reb, "reb"],
    ["AST", (r) => r.ast, "ast"], ["STL", (r) => r.stl, "stl"], ["BLK", (r) => r.blk, "blk"],
    ["TO", (r) => r.tov, "tov"], ["PF", (r) => r.pf, "pf"],
  ];
  const shown = cols.filter(([, , k]) => !k || has(k));
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 font-semibold">{title}</h3>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-white/60">
          <tr><th className="py-1 pr-2">#</th><th className="pr-4">Player</th>{shown.map(([h]) => <th key={h} className="px-2 text-right">{h}</th>)}</tr>
        </thead>
        <tbody>
          {players.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="py-1 pr-2 font-mono">{r.jersey_number}</td>
              <td className="pr-4">{r.name}</td>
              {shown.map(([h, f]) => <td key={h} className="px-2 text-right font-mono">{f(r) ?? ""}</td>)}
            </tr>
          ))}
          {lines.length > 1 && <tr className="border-t border-line font-semibold">
            <td /><td className="pr-4">Total</td>
            {shown.map(([h, , k]) => {
              const v = h === "FG" ? `${ma(sum("fgm"), sum("fga"))} ${pct(sum("fgm"), sum("fga"))}`
                : h === "3P" ? `${ma(sum("fg3m"), sum("fg3a"))} ${pct(sum("fg3m"), sum("fg3a"))}`
                : h === "FT" ? `${ma(sum("ftm"), sum("fta"))} ${pct(sum("ftm"), sum("fta"))}`
                : k ? sum(k) : "";
              return <td key={h} className="px-2 text-right font-mono">{v}</td>;
            })}
          </tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function BoxScore({ game, stats }: { game: Game; stats: StatLine[] }) {
  if (!stats.length) return <section className="card"><h2 className="mb-1 text-lg font-semibold">Box score</h2><p className="muted">Import the Tiger Tally file to fill this in.</p></section>;
  const us = stats.filter((s) => s.side === "us");
  const opp = stats.filter((s) => s.side === "opp");
  const pts = (rows: StatLine[]) => {
    const p = rows.filter((r) => !r.is_team_total);
    return (p.length ? p : rows).reduce((s, r) => s + (r.pts ?? 0), 0);
  };
  const usPts = pts(us), oppPts = pts(opp);
  const mismatch = game.our_score != null && (usPts !== game.our_score || (opp.length > 0 && oppPts !== game.opp_score));
  return (
    <section className="card space-y-5">
      <h2 className="text-lg font-semibold">Box score <span className="muted">(Tiger Tally)</span></h2>
      {mismatch && (
        <p className="rounded bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          Tally points ({usPts}{opp.length ? `-${oppPts}` : ""}) don&apos;t match the final score ({game.our_score}-{game.opp_score}). Check the Tally before sharing.
        </p>
      )}
      <Table title="Tigers" rows={us} />
      {opp.length > 0 && <Table title={game.opponent} rows={opp} />}
    </section>
  );
}
