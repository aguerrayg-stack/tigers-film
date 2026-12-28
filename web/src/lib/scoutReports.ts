import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Scouting report PDFs for a team we scout, kept in private storage next to the stat files:
 * <team id>/scouting/<their name>/coaches-<time>.pdf and players-<time>.pdf. The newest of each counts.
 * players-full-<time>.pdf is a copy of the full report that the coach chose to show the players.
 */
export type ReportKind = "coaches" | "players";
export type ScoutReports = Partial<Record<ReportKind, { path: string; added: string | null }>>;

export const REPORT_BUCKET = "tally";
export const reportFolder = (teamId: string, name: string) =>
  `${teamId}/scouting/${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "team"}`;

/** Are the players shown the full report, not a page of their own? */
export const showsFull = (r: ScoutReports) => /\/players-full-/.test(r.players?.path ?? "");

/** The players' page says so in its file name, like "Lopez Scout - Players.pdf". Anything else has the coaches' plan in it. */
export const reportKind = (fileName: string): ReportKind => (/player/i.test(fileName) ? "players" : "coaches");

export async function loadScoutReports(supabase: SupabaseClient, teamId: string, name: string, isCoach: boolean): Promise<ScoutReports> {
  const folder = reportFolder(teamId, name);
  const { data } = await supabase.storage.from(REPORT_BUCKET).list(folder, { sortBy: { column: "name", order: "desc" } });
  const out: ScoutReports = {};
  for (const kind of isCoach ? (["coaches", "players"] as const) : (["players"] as const)) {
    const f = data?.find((x) => x.name.startsWith(`${kind}-`));
    if (f) out[kind] = { path: `${folder}/${f.name}`, added: f.created_at ?? null };
  }
  return out;
}
