import type { SupabaseClient } from "@supabase/supabase-js";
import { sameTeam, scoutHref, scoutedTeams, type Basket } from "./baskets";
import { currentSeason, isScouting, isUpcoming, type ListedGame } from "./games";

/** A team in the scout room: every game with film of them, and when we play them if that's coming up. */
export type RoomTeam = { name: string; /** Newest first. */ games: ListedGame[]; next?: ListedGame };

/** Teams with a link that still works. */
export async function sharedTeams(supabase: SupabaseClient, teamId: string): Promise<string[]> {
  const { data } = await supabase.from("share_links").select("opponent").eq("team_id", teamId).is("revoked_at", null);
  return (data ?? []).map((l) => l.opponent as string);
}

/**
 * Teams with film to scout in a season: the next ones we play first, then the newest film. War Room is for scouting, so a team
 * that is only on film from a game of ours stays out, unless somebody has a link to it.
 */
export function roomTeams(games: ListedGame[], baskets: Basket[], season: string, shared: string[]): RoomTeam[] {
  const known = scoutedTeams(baskets, season, []), teams: RoomTeam[] = [];
  for (const g of games.filter((x) => x.season === season)) {
    // Our own games count once their scorers are named: that's film of them too.
    if (!isScouting(g) && !known.some((t) => t.games.includes(g.id))) continue;
    const t = teams.find((x) => sameTeam(x.name, g.opponent));
    if (t) t.games.push(g); else teams.push({ name: g.opponent, games: [g] });
  }
  for (const t of teams) t.next = games.filter((g) => isUpcoming(g) && sameTeam(g.opponent, t.name)).at(-1);
  const rank = (t: RoomTeam) => (t.next ? 0 : t.games.some(isScouting) ? 1 : 2);
  return teams.filter((t) => t.games.some(isScouting) || shared.some((s) => sameTeam(s, t.name))).sort((a, b) => rank(a) - rank(b) || (a.next && b.next ? a.next.game_date.localeCompare(b.next.game_date) : b.games[0].game_date.localeCompare(a.games[0].game_date)));
}

/** This season's teams, or the last season's that had any. */
export function latestTeams(games: ListedGame[], baskets: Basket[], shared: string[]): RoomTeam[] {
  const seasons = [...new Set([currentSeason(games), ...games.map((g) => g.season)])];
  return seasons.map((s) => roomTeams(games, baskets, s, shared)).find((t) => t.length > 0) ?? [];
}

/** Where a team opens: all its games together, when there are several. */
export const roomHref = (t: RoomTeam) => `/scouting/${t.games[0].id}${t.games.length > 1 ? "?games=all" : ""}`;

export type Tool = "players" | "tag" | "playlists" | "shots" | "stats" | "progression" | "report" | "share" | "setup";
export type MenuItem = { key: Tool; label: string; href: string; note?: string };

/** Every tool for a scouted team, the same list on each of its pages. */
export function scoutMenu({ team, game, all, scouting, isCoach, left = 0 }: {
  team: string; /** The game its film tools open. */ game: string; /** Looking at every game of theirs, not one. */ all: boolean; /** Film of two other teams, not a game of ours. */ scouting: boolean; isCoach: boolean; /** Baskets with no scorer yet. */ left?: number;
}): MenuItem[] {
  const film = scouting ? `/scouting/${game}/film` : `/games/${game}`, room = (view?: string) => {
    const q = new URLSearchParams({ ...(all ? { games: "all" } : {}), ...(view ? { view } : {}) }).toString();
    return `/scouting/${game}${q ? `?${q}` : ""}`;
  };
  return [
    { key: "players", label: "Players", href: room() },
    ...(isCoach ? [{ key: "tag" as const, label: "Tag film", href: `${film}?tab=film`, note: left > 0 ? `${left} to check` : undefined }] : []),
    { key: "playlists", label: "Playlists", href: scoutHref(team, undefined, all ? undefined : game) },
    { key: "shots", label: "Shots", href: room("shots") },
    { key: "stats", label: "Stats", href: room("stats") },
    { key: "progression", label: "Progression", href: `${film}?tab=film&watch=scoring` },
    { key: "report", label: "Report", href: `${scoutHref(team)}?view=report` },
    ...(isCoach ? [{ key: "share" as const, label: "Share", href: room("share") }, { key: "setup" as const, label: "Setup", href: `${film}?tab=setup` }] : []),
  ];
}
