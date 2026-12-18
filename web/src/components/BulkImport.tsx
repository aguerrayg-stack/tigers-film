"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { seasonFor } from "@/lib/season";
import { FIELD_LABELS, STAT_FIELDS, guessColumnMap, parseCsv, sideTotals, toStatRows, type ParsedRow, type StatField, type TallyReport } from "@/lib/tally";
import { dateFromFileName, gameFromMeta, saveBoxScore } from "@/lib/importTally";

const OUR_NAMES = ["mercedes", "tigers"];

export type ExistingGame = { id: string; team_id: string; season: string; game_date: string; opponent: string; our_score: number | null; has_tally: boolean };

/** Which team's stats a file holds. Hudl often exports one team per file. */
type Teams = "both" | "us" | "opp";

type Item = {
  key: string; file: File; report: TallyReport | null; rawRows: Record<string, string>[]; headers: string[];
  map: Partial<Record<StatField, string>>; sideCol: string; teams: Teams; rows: ParsedRow[];
  date: string; opponent: string; location: string; gameId: string | "new";
  status: "ready" | "saving" | "done" | "error" | "skip"; note: string;
};

const rowsOf = (i: Pick<Item, "rawRows" | "map" | "sideCol" | "teams">) => toStatRows(i.rawRows, i.map, {
  ourNames: OUR_NAMES, sideColumn: i.teams === "both" ? i.sideCol || undefined : undefined,
  forceSide: i.teams === "both" ? undefined : i.teams,
});
// Columns a box score needs to be useful; the coach is asked to check the match when any is missing.
const KEY_FIELDS: StatField[] = ["name", "pts", "fgm", "fg3m", "ftm"];

const sameTeam = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/\b(high|hs|school|varsity|jv)\b/g, "").replace(/[^a-z]/g, "");
  return !!n(a) && !!n(b) && (n(a).includes(n(b)) || n(b).includes(n(a)));
};

/** Pick the game a file belongs to: same date, and the same opponent when two games share a date. */
function matchGame(games: ExistingGame[], date: string, opponent: string) {
  const onDay = games.filter((g) => g.game_date === date);
  return onDay.find((g) => sameTeam(g.opponent, opponent)) ?? (onDay.length === 1 ? onDay[0] : undefined);
}

/**
 * Import Tiger Tally files (and other box score CSVs) for many games at once. Each file
 * is matched to a game by its date and opponent; games that don't exist yet are created.
 */
export default function BulkImport({ teamId, games }: { teamId: string; games: ExistingGame[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);

  async function add(files: FileList) {
    const next: Item[] = [];
    for (const file of Array.from(files)) {
      const base = { key: `${file.name}-${file.size}-${file.lastModified}`, file, rawRows: [], headers: [], map: {}, sideCol: "", teams: "both" as Teams, rows: [], report: null,
        date: "", opponent: "", location: "home", gameId: "new" as const };
      try {
        const { headers, rows, report } = parseCsv(await file.text());
        if (!headers.length) throw new Error("no header row");
        const map = guessColumnMap(headers);
        const sideCol = headers.find((h) => /^(team|side|squad)$/i.test(h)) ?? "";
        // A file with no team column and no team section rows is one team: ours unless the coach says otherwise.
        const teams: Teams = report || sideCol ? "both" : "us";
        const parsed = rowsOf({ rawRows: rows, map, sideCol, teams });
        if (!parsed.length) throw new Error("no player lines found");
        const missing = KEY_FIELDS.filter((f) => !map[f]);
        const fallbackOpp = sideCol ? rows.map((r) => r[sideCol]).find((v) => v && !OUR_NAMES.some((o) => v.toLowerCase().includes(o))) ?? "" : "";
        const meta = gameFromMeta(report?.meta ?? {}, fallbackOpp, OUR_NAMES);
        const date = meta.date ?? dateFromFileName(file.name) ?? "";
        const hit = date ? matchGame(games, date, meta.opponent) : undefined;
        next.push({ ...base, report, rawRows: rows, headers, map, sideCol, teams, rows: parsed, date,
          opponent: hit?.opponent ?? meta.opponent, location: meta.location, gameId: hit?.id ?? "new",
          status: "ready", note: report ? "Tiger Tally" : `Box score CSV${missing.length ? ` · check columns (no ${missing.map((f) => FIELD_LABELS[f]).join(", ")})` : ""}` });
      } catch (e) {
        next.push({ ...base, status: "error", note: `Couldn't read: ${(e as Error).message}` });
      }
    }
    setItems((cur) => [...cur.filter((c) => !next.some((n) => n.key === c.key)), ...next]
      .sort((a, b) => a.date.localeCompare(b.date)));
  }

  const update = (key: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => {
    if (i.key !== key) return i;
    const n = { ...i, ...patch };
    if (patch.map !== undefined || patch.teams !== undefined) n.rows = rowsOf(n);
    if (patch.date !== undefined || patch.opponent !== undefined) {
      n.gameId = matchGame(games, n.date, n.opponent)?.id ?? "new";
      if (n.status === "error" && n.rows.length) n.status = "ready";
    }
    return n;
  }));

  async function importAll() {
    setBusy(true);
    const supabase = createClient();
    for (const it of items) {
      if (it.status !== "ready") continue;
      if (!it.date || !it.opponent) { update(it.key, { status: "error", note: "Needs a date and an opponent." }); continue; }
      update(it.key, { status: "saving" });
      try {
        let game = games.find((g) => g.id === it.gameId);
        if (!game) {
          const { data, error } = await supabase.from("games").insert({
            team_id: teamId, season: seasonFor(it.date), game_date: it.date, opponent: it.opponent,
            location: it.location, kind: "game",
          }).select("id, team_id, season, game_date, opponent, our_score").single();
          if (error) throw error;
          game = { ...data, has_tally: false };
          games.push(game); // later files for the same game find it
        }
        const { lines, totals } = await saveBoxScore(supabase, game, {
          file: it.file, rows: it.rows, report: it.report, rawRows: it.rawRows, map: it.map, sideCol: it.sideCol,
          onlySide: it.teams === "both" ? undefined : it.teams, source: it.report ? "tally" : "csv",
        });
        update(it.key, { status: "done", gameId: game.id, note: `${lines} lines · ${totals.us}-${totals.opp}` });
      } catch (e) {
        update(it.key, { status: "error", note: (e as { message?: string }).message ?? String(e) });
      }
    }
    setBusy(false);
    router.refresh();
  }

  const ready = items.filter((i) => i.status === "ready").length;

  return (
    <section className="card space-y-4">
      <input type="file" multiple accept=".csv,text/csv"
        className="block text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white"
        onChange={(e) => e.target.files?.length && add(e.target.files)} />
      {items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-white/60">
              <tr><th className="py-1">File</th><th>Date</th><th>Opponent</th><th>Stats for</th><th>Game</th><th className="pr-2 text-right">Score (file)</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const t = sideTotals(it.rows);
                const g = games.find((x) => x.id === it.gameId);
                const editable = it.status === "ready" || it.status === "error";
                return (
                  <Fragment key={it.key}>
                  <tr className="border-t border-line align-middle">
                    <td className="max-w-48 truncate py-1.5 pr-2" title={it.file.name}>{it.file.name}<div className="text-xs text-white/50">{it.note}</div></td>
                    <td className="pr-2"><input type="date" className="input w-36 py-1" value={it.date} disabled={!editable}
                      onChange={(e) => update(it.key, { date: e.target.value })} /></td>
                    <td className="pr-2"><input className="input w-40 py-1" value={it.opponent} disabled={!editable}
                      onChange={(e) => update(it.key, { opponent: e.target.value })} /></td>
                    <td className="pr-2">
                      <select className="input w-32 py-1" value={it.teams} disabled={!editable}
                        onChange={(e) => update(it.key, { teams: e.target.value as Teams })}>
                        <option value="both">Both teams</option>
                        <option value="us">Tigers only</option>
                        <option value="opp">Opponent only</option>
                      </select>
                    </td>
                    <td className="pr-2 text-xs">
                      {g ? <Link href={`/games/${g.id}`} className="hover:text-accent">Existing game{g.has_tally ? (it.teams === "both" ? " (box score will be replaced)" : ` (${it.teams === "us" ? "Tigers" : "opponent"} lines will be replaced)`) : ""}</Link>
                        : <span className="text-accent">New game</span>}
                    </td>
                    <td className="pr-2 text-right font-mono">{it.rows.length ? `${t.us}-${t.opp}` : ""}</td>
                    <td className="pr-2 text-xs">
                      {it.status === "done" ? <span className="text-emerald-300">✓ Imported</span>
                        : it.status === "saving" ? "Saving…" : it.status === "error" ? <span className="text-amber-300">Needs a look</span>
                        : it.status === "skip" ? <span className="text-white/50">Skipped</span> : "Ready"}
                    </td>
                    <td className="text-right">
                      {editable && <button className="text-xs text-white/50 hover:text-white"
                        onClick={() => update(it.key, { status: it.status === "skip" ? "ready" : "skip" })}>skip</button>}
                      {it.status === "skip" && <button className="text-xs text-white/50 hover:text-white" onClick={() => update(it.key, { status: "ready" })}>undo</button>}
                    </td>
                  </tr>
                  {!it.report && it.headers.length > 0 && editable && (
                    <tr><td colSpan={8} className="pb-2">
                      <details>
                        <summary className="cursor-pointer text-xs text-white/60">Columns ({Object.keys(it.map).length} matched) · {it.rows.length} lines</summary>
                        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {STAT_FIELDS.map((f) => (
                            <label key={f} className="text-xs">
                              <span className="text-white/60">{FIELD_LABELS[f]}</span>
                              <select className="input mt-0.5 py-1" value={it.map[f] ?? ""}
                                onChange={(e) => update(it.key, { map: { ...it.map, [f]: e.target.value || undefined } })}>
                                <option value="">—</option>
                                {it.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      </details>
                    </td></tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && (
        <div className="flex items-center gap-3">
          <button className="btn" disabled={busy || !ready} onClick={importAll}>Import {ready} file{ready === 1 ? "" : "s"}</button>
          <button className="btn-ghost" disabled={busy} onClick={() => setItems([])}>Clear</button>
          <Link href="/shots" className="ml-auto muted hover:text-white">Season shot charts →</Link>
        </div>
      )}
    </section>
  );
}
