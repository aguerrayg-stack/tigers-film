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
          <tr><th className="py-1 pr-2">#</th><th className="w-full pr-4">Player</th>{shown.map(([h]) => <th key={h} className="px-2 text-right whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody>
          {players.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="py-1 pr-2 font-mono">{r.jersey_number}</td>
              <td className="pr-4 whitespace-nowrap">{r.name}</td>
              {shown.map(([h, f]) => <td key={h} className="px-2 text-right font-mono whitespace-nowrap tabular-nums">{f(r) ?? ""}</td>)}
            </tr>
          ))}
          {lines.length > 1 && <tr className="border-t border-line font-semibold">
            <td /><td className="pr-4">Total</td>
            {shown.map(([h, , k]) => {
              const v = h === "FG" ? `${ma(sum("fgm"), sum("fga"))} ${pct(sum("fgm"), sum("fga"))}`
                : h === "3P" ? `${ma(sum("fg3m"), sum("fg3a"))} ${pct(sum("fg3m"), sum("fg3a"))}`
                : h === "FT" ? `${ma(sum("ftm"), sum("fta"))} ${pct(sum("ftm"), sum("fta"))}`
                : k ? sum(k) : "";
              return <td key={h} className="px-2 text-right font-mono whitespace-nowrap tabular-nums">{v}</td>;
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
      <Table title={game.kind === "scouting" ? game.other_team || "Other team" : "Tigers"} rows={us} />
      {opp.length > 0 && <Table title={game.opponent} rows={opp} />}
    </section>
  );
}

type Totals = { pts: number; fgm: number; fga: number; fg3m: number; fg3a: number; ftm: number; fta: number; reb: number; ast: number; tov: number; has: Record<string, boolean> };

/** One side's totals: from its player lines, or its team line when that is all the Tally has. */
function totals(rows: StatLine[]): Totals {
  const players = rows.filter((r) => !r.is_team_total);
  const use = players.length ? players : rows;
  const sum = (k: keyof StatLine) => use.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const has = (k: keyof StatLine) => use.some((r) => r[k] != null);
  const reb = has("reb") ? sum("reb") : sum("oreb") + sum("dreb");
  return {
    pts: sum("pts"), fgm: sum("fgm"), fga: sum("fga"), fg3m: sum("fg3m"), fg3a: sum("fg3a"), ftm: sum("ftm"), fta: sum("fta"),
    reb, ast: sum("ast"), tov: sum("tov"),
    has: { fg: has("fga"), fg3: has("fg3a"), ft: has("fta"), reb: has("reb") || has("oreb") || has("dreb"), ast: has("ast"), tov: has("tov") },
  };
}

/** Tigers vs opponent side by side, with the better side of each stat lit up. */
export function TeamCompare({ stats, ourName, opponent }: { stats: StatLine[]; ourName: string; opponent: string }) {
  const us = totals(stats.filter((s) => s.side === "us"));
  const op = totals(stats.filter((s) => s.side === "opp"));
  const hasOpp = stats.some((s) => s.side === "opp");
  const p = (m: number, a: number) => (a ? Math.round((m / a) * 100) : null);
  const rows: { label: string; key: string; u: number | null; o: number | null; show: string; showO: string; lowerBetter?: boolean }[] = [
    { label: "FG%", key: "fg", u: p(us.fgm, us.fga), o: p(op.fgm, op.fga), show: `${us.fgm}-${us.fga}`, showO: `${op.fgm}-${op.fga}` },
    { label: "3P%", key: "fg3", u: p(us.fg3m, us.fg3a), o: p(op.fg3m, op.fg3a), show: `${us.fg3m}-${us.fg3a}`, showO: `${op.fg3m}-${op.fg3a}` },
    { label: "FT%", key: "ft", u: p(us.ftm, us.fta), o: p(op.ftm, op.fta), show: `${us.ftm}-${us.fta}`, showO: `${op.ftm}-${op.fta}` },
    { label: "Rebounds", key: "reb", u: us.reb, o: op.reb, show: "", showO: "" },
    { label: "Assists", key: "ast", u: us.ast, o: op.ast, show: "", showO: "" },
    { label: "Turnovers", key: "tov", u: us.tov, o: op.tov, show: "", showO: "", lowerBetter: true },
  ];
  const shown = rows.filter((r) => us.has[r.key] || op.has[r.key]);
  if (!shown.length) return null;
  const fmt = (v: number | null, pct: boolean) => (v == null ? "–" : pct ? `${v}%` : String(v));
  return (
    <section className="card">
      <h2 className="mb-3 text-lg font-semibold">Team comparison</h2>
      <div className="mx-auto grid max-w-2xl grid-cols-[1fr_auto_1fr] items-center gap-x-5 gap-y-3 text-sm">
        <span className="text-right font-semibold">{ourName}</span><span />
        <span className="font-semibold">{hasOpp ? opponent : `${opponent} (no Tally)`}</span>
        {shown.map((r) => {
          const pct = r.label.endsWith("%");
          const cmp = r.u != null && r.o != null && hasOpp && op.has[r.key] ? Math.sign((r.u - r.o) * (r.lowerBetter ? -1 : 1)) : 0;
          const share = (v: number | null) => {
            const tot = (r.u ?? 0) + (hasOpp && op.has[r.key] ? r.o ?? 0 : 0);
            return tot && v != null ? `${Math.round((v / tot) * 100)}%` : "0%";
          };
          return (
            <div key={r.label} className="contents">
              <div className="space-y-1">
                <p className={`text-right font-mono tabular-nums ${cmp > 0 ? "font-bold text-accent" : ""}`}>
                  {r.show && <span className="mr-2 text-xs text-white/45">{r.show}</span>}{fmt(r.u, pct)}
                </p>
                {!pct && <div className="flex h-1.5 justify-end rounded-full bg-white/5"><div className={`rounded-full ${cmp > 0 ? "bg-accent" : "bg-white/30"}`} style={{ width: share(r.u) }} /></div>}
              </div>
              <span className="label mb-0 text-center">{r.label}</span>
              <div className="space-y-1">
                <p className={`font-mono tabular-nums ${cmp < 0 ? "font-bold text-accent" : ""}`}>
                  {hasOpp && op.has[r.key] ? <>{fmt(r.o, pct)}{r.showO && <span className="ml-2 text-xs text-white/45">{r.showO}</span>}</> : "–"}
                </p>
                {!pct && hasOpp && op.has[r.key] && <div className="flex h-1.5 rounded-full bg-white/5"><div className={`rounded-full ${cmp < 0 ? "bg-accent" : "bg-white/30"}`} style={{ width: share(r.o) }} /></div>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
