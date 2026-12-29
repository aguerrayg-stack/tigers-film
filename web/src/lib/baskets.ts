import type { SupabaseClient } from "@supabase/supabase-js";
import { passer } from "./assists";
import type { ClipEvent } from "./types";

export type BasketGame = { opponent: string; game_date: string; season: string; kind: string; location: string | null; film_source: string | null; film_url: string | null; /** Scouting film: who the scouted team played. */ other_team?: string | null };
export type Basket = ClipEvent & { games: BasketGame };
export type PlayerBaskets = { jersey: string; name: string; baskets: Basket[]; games: number; /** Teammates' baskets they passed for, where the coach said so. */ assists: number };

/** Every made basket and free throw found on a team's film, oldest film time first. "Not a basket" clips are left out. */
export async function loadBaskets(supabase: SupabaseClient, teamId: string, jersey?: string): Promise<Basket[]> {
  const out: Basket[] = [];
  // Supabase returns at most 1,000 rows a request: read page by page.
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("events")
      .select("*, games!inner(*)")
      .eq("games.team_id", teamId).in("type", ["made_fg", "ft_made"]);
    if (jersey) q = q.eq("side", "us").eq("jersey_read", jersey).not("confirmed_at", "is", null);
    const { data, error } = await q.order("t_start_s").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Basket[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  return out.filter((e) => !e.extra?.rejected);
}

/** Is this one of our players' confirmed baskets? Scouting film is other teams' players, so it never counts. */
export const isOurs = (e: Basket) => e.side === "us" && !!e.confirmed_at && !!e.jersey_read && e.games.kind !== "scouting";

/** Points and makes in some baskets. An and-one is a two and a free throw. */
export function makes(list: Basket[]) {
  const n = { points: 0, twos: 0, threes: 0, fts: 0 };
  for (const e of list) {
    const p = e.points ?? 0, andOne = e.extra?.play === "and_one";
    n.points += p;
    if (e.type === "ft_made") n.fts += p;
    else if (p === 3 && !andOne) n.threes++;
    else { n.twos++; if (andOne) n.fts += Math.max(0, p - 2); }
  }
  return n;
}

/** Our players' points a game from the box scores, by jersey number. */
export async function pointsPerGame(supabase: SupabaseClient, teamId: string, season: string) {
  const { data } = await supabase.from("player_game_stats").select("jersey_number, pts, games!inner(team_id, season, kind)")
    .eq("games.team_id", teamId).eq("games.season", season).neq("games.kind", "scouting").eq("side", "us").eq("is_team_total", false).not("jersey_number", "is", null);
  const sums = new Map<string, { pts: number; n: number }>();
  for (const l of data ?? []) {
    const s = sums.get(l.jersey_number) ?? { pts: 0, n: 0 };
    sums.set(l.jersey_number, { pts: s.pts + (l.pts ?? 0), n: s.n + 1 });
  }
  return new Map([...sums].map(([j, s]) => [j, s.pts / s.n]));
}

/** Newest game first, then film order. */
export const byGameThenTime = (a: Basket, b: Basket) =>
  b.games.game_date.localeCompare(a.games.game_date) || a.game_id.localeCompare(b.game_id) || a.t_start_s - b.t_start_s;

/**
 * Our players with baskets on film, most baskets first. Grouped by jersey number, because the
 * same player can be "Pep" in one Tally and "Jayden Pimentel" in the next.
 */
export function playersOf(baskets: Basket[], roster: Map<string, string>): PlayerBaskets[] {
  return byJersey(baskets.filter(isOurs), roster);
}

const assistsBy = (jersey: string, baskets: Basket[]) => baskets.filter((e) => passer(e)?.jersey === jersey).length;

function byJersey(baskets: Basket[], roster: Map<string, string>): PlayerBaskets[] {
  const map = new Map<string, Basket[]>();
  for (const e of baskets) map.set(e.jersey_read!, [...(map.get(e.jersey_read!) ?? []), e]);
  return [...map].map(([jersey, list]) => {
    list.sort(byGameThenTime);
    return { jersey, name: roster.get(jersey) ?? nameOn(list), baskets: list, games: new Set(list.map((e) => e.game_id)).size, assists: assistsBy(jersey, baskets) };
  }).sort((a, b) => b.baskets.length - a.baskets.length || Number(a.jersey) - Number(b.jersey));
}

export type ScoutedTeam = {
  name: string; /** Games with film of them, newest first. */ games: string[]; players: PlayerBaskets[]; /** Every basket of theirs with a scorer. */ baskets: Basket[];
  /** Their baskets nobody has named a scorer for yet, by game. */ toCheck: Map<string, number>;
};

/** Playlist page of a team we scout, or of one of its players. */
export function scoutHref(team: string, jersey?: string, /** Only their clips from this game. */ game?: string) {
  const q = new URLSearchParams({ ...(jersey ? { player: jersey } : {}), ...(game ? { game } : {}) }).toString();
  return `/playlists/scouting/${encodeURIComponent(team)}${q ? `?${q}` : ""}`;
}

/** A scouted team as it is in one game: only the players who scored in it, with those baskets. */
export function inGame(t: ScoutedTeam, game: string): ScoutedTeam {
  const here = (list: Basket[]) => list.filter((e) => e.game_id === game), left = t.toCheck.get(game);
  return {
    name: t.name, games: [game], baskets: here(t.baskets), toCheck: new Map(left ? [[game, left]] : []),
    players: t.players.map((p) => ({ ...p, baskets: here(p.baskets), games: 1, assists: assistsBy(p.jersey, here(t.baskets)) })).filter((p) => p.baskets.length).sort((a, b) => b.baskets.length - a.baskets.length || Number(a.jersey) - Number(b.jersey)),
  };
}

export const sameTeam = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Teams we scout this season and each of their players' baskets, across every game with film of them.
 * That's a team with scouting film, or one we played once the coach has named the scorer on at least half their baskets.
 */
export function scoutedTeams(baskets: Basket[], season: string, rosters: OppRoster[]): ScoutedTeam[] {
  const inSeason = baskets.filter((e) => e.games.season === season && e.side === "opp").sort(byGameThenTime);
  const names = new Map(inSeason.map((e) => [e.games.opponent.trim().toLowerCase(), e.games.opponent.trim()]));
  return [...names.values()].flatMap((name) => {
    const theirs = inSeason.filter((e) => sameTeam(e.games.opponent, name));
    const named = theirs.filter((e) => e.confirmed_at && e.jersey_read);
    if (!theirs.some((e) => e.games.kind === "scouting") && named.length * 2 < theirs.length) return [];
    const toCheck = new Map<string, number>();
    for (const e of theirs) if (!e.confirmed_at || !e.jersey_read) toCheck.set(e.game_id, (toCheck.get(e.game_id) ?? 0) + 1);
    const roster = new Map(rosters.filter((r) => sameTeam(r.opponent_name ?? "", name) && !r.name.startsWith("#")).map((r) => [r.jersey_number, r.name]));
    return [{ name, games: [...new Set(theirs.map((e) => e.game_id))], players: byJersey(named, roster), baskets: named, toCheck }];
  });
}

/** What the other team made against a team we scout, from scouting film only: in our own games those are our players' baskets. */
export const scoredOn = (baskets: Basket[], team: string, season: string) =>
  baskets.filter((e) => e.side === "us" && !!e.confirmed_at && e.games.kind === "scouting" && e.games.season === season && sameTeam(e.games.opponent, team)).sort(byGameThenTime);

/** Whose baskets those are: the other team's name, or "Other teams" when the film has several. */
export function otherTeam(against: Basket[]) {
  const names = [...new Set(against.map((e) => (e.games.other_team || "Other team").trim()))];
  return names.length === 1 ? names[0] : "Other teams";
}

export type OppRoster = { jersey_number: string; name: string; opponent_name: string | null };

/** Other teams' rosters for a season. A player saved with no name is called by the number, like "#5". */
export async function opponentRosters(supabase: SupabaseClient, teamId: string, season: string): Promise<OppRoster[]> {
  const { data } = await supabase.from("players").select("jersey_number, name, opponent_name").eq("team_id", teamId).eq("season", season).eq("is_opponent", true);
  return data ?? [];
}

/** Who a clip's game was against, from the side of the player in it: scouting film names the team they played, our own film names us. */
export const gameAgainst = (g: BasketGame, us: string) => (g.kind === "scouting" ? g.other_team || "Other team" : us);

/** The name used in the newest game that has one: "#2 Pep" is "Pep". */
function nameOn(list: Basket[]) {
  for (const e of list) {
    const name = (e.extra?.scorer_label ?? "").replace(/^#\d+\s*/, "").trim();
    if (name) return name;
  }
  return "";
}

/** Our roster names by jersey number for a season. */
export async function rosterNames(supabase: SupabaseClient, teamId: string, season: string) {
  const { data } = await supabase.from("players").select("jersey_number, name").eq("team_id", teamId).eq("season", season).eq("is_opponent", false);
  return new Map((data ?? []).map((p) => [p.jersey_number as string, p.name as string]));
}
