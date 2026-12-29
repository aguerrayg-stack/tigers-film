import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "./supabase/env";
import { scoredOn, scoutedTeams, type Basket, type OppRoster } from "./baskets";
import { tagLabels } from "./clipTags";
import { tokenOf } from "./shareCode";
import { tagsByEvent, type TagRow } from "./playTags";

/** Links to the film last this long after the page is opened. */
const HOURS = 12;

type SharedClip = Basket & { tags: TagRow[] };
type Shared = { team_id: string; us: string; opponent: string; season: string; roster: OppRoster[]; clips: SharedClip[]; /** What the other team made in scouting film. Missing until its database step is run. */ against?: SharedClip[] };

/** What a players' link opens, or null when it's off or wrong. Reads as nobody in particular: the link is the only key. */
export async function loadShared(code: string) {
  const token = tokenOf(code);
  if (!token) return null;
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { "x-share-token": token } } });
  const { data, error } = await supabase.rpc("shared_scout", { link_token: token });
  if (error) throw new Error(error.message);
  const s = data as Shared | null;
  if (!s) return null;
  const all = [...s.clips, ...(s.against ?? [])], rows = all.flatMap((c) => c.tags);
  const baskets = all.map((c) => ({ ...c, tags: undefined, title: null, note: null, source: "coach", player_id: null, games: { ...c.games, location: null, film_source: null, film_url: null } }) as Basket);
  const team = scoutedTeams(baskets, s.season, s.roster)[0];
  if (!team) return null;
  const tags: Record<string, string[]> = {};
  const byId = tagsByEvent(baskets, [], rows);
  for (const e of baskets) tags[e.id] = tagLabels(e, byId.get(e.id) ?? []);
  return { supabase, team, tags, rows, against: scoredOn(baskets, team.name, s.season), us: s.us, teamId: s.team_id };
}

/** Ready-to-play links for some clips, by path. */
export async function filmLinks(supabase: SupabaseClient, baskets: Basket[]) {
  const paths = [...new Set(baskets.flatMap((e) => (e.clip_status === "ready" && e.clip_path ? [e.clip_path] : [])))];
  if (!paths.length) return {};
  const { data } = await supabase.storage.from("clips").createSignedUrls(paths, HOURS * 3600);
  return Object.fromEntries((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])));
}
