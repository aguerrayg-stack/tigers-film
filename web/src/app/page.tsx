import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { createTeam } from "./actions";

const FILM_LABEL: Record<string, string> = {
  none: "No film", waiting: "Waiting for Mac", processing: "Processing", ready: "Clips ready", error: "Film error",
};

export default async function Home() {
  const { supabase, user, team, role } = await getSession();
  if (!user) redirect("/login");

  if (!team) {
    return (
      <div className="mx-auto mt-10 max-w-md card">
        <p className="eyebrow">Welcome to War Room</p>
        <h1 className="mb-2 text-xl font-bold">Set up your team</h1>
        <p className="mb-4 muted">You become the team&apos;s coach. You can invite assistants and players later.</p>
        <form action={createTeam} className="space-y-3">
          <div><label className="label">Team name</label><input name="name" className="input" defaultValue="Mercedes Tigers Boys Varsity" required /></div>
          <div><label className="label">Short name</label><input name="short" className="input" defaultValue="Mercedes" /></div>
          <button className="btn">Create team</button>
        </form>
      </div>
    );
  }

  const { data: games } = await supabase
    .from("games")
    .select("id, game_date, opponent, location, kind, our_score, opp_score, film_status, events(count), player_game_stats(count)")
    .eq("team_id", team.id)
    .order("game_date", { ascending: false });

  const played = (games ?? []).filter((g) => g.kind === "game" && g.our_score != null && g.opp_score != null);
  const wins = played.filter((g) => g.our_score! > g.opp_score!).length;
  const losses = played.filter((g) => g.our_score! < g.opp_score!).length;
  const totalClips = (games ?? []).reduce((n, g) => n + ((g.events as unknown as { count: number }[])[0]?.count ?? 0), 0);
  const ourGames = (games ?? []).filter((g) => g.kind !== "scouting");
  const withTally = ourGames.filter((g) => ((g.player_game_stats as unknown as { count: number }[])[0]?.count ?? 0) > 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="eyebrow">{team.name}</p>
          <h1 className="text-3xl font-bold">Games</h1>
        </div>
        {role === "coach" && <Link href="/games/new" className="btn ml-auto">+ Add game</Link>}
      </div>

      {!!games?.length && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Record" value={`${wins}-${losses}`} accent />
          <Stat label="Games" value={String(ourGames.length)} />
          <Stat label="With Tally" value={`${withTally}/${ourGames.length}`} />
          <Stat label="Clips" value={String(totalClips)} />
        </div>
      )}

      {!games?.length && (
        <div className="card text-center">
          <p className="font-semibold">No games yet</p>
          <p className="muted">Add one, import its Tiger Tally file, and pick its film on your Mac.</p>
        </div>
      )}
      <ul className="space-y-2">
        {games?.map((g) => {
          const scouting = g.kind === "scouting";
          const has = g.our_score != null && g.opp_score != null;
          const wl = has && !scouting ? (g.our_score! > g.opp_score! ? "W" : g.our_score! < g.opp_score! ? "L" : "T") : null;
          const clips = (g.events as unknown as { count: number }[])[0]?.count ?? 0;
          const hasTally = ((g.player_game_stats as unknown as { count: number }[])[0]?.count ?? 0) > 0;
          return (
            <li key={g.id}>
              <Link href={`/games/${g.id}`} className="card group flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-bold ${
                  wl === "W" ? "bg-win/15 text-win" : wl === "L" ? "bg-loss/15 text-loss" : "bg-white/5 text-white/40"}`}>
                  {wl ?? "–"}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold group-hover:text-accent">{scouting ? `Scout: ${g.opponent}` : `${g.location === "away" ? "@ " : "vs "}${g.opponent}`}</span>
                  <span className="block font-mono text-xs text-white/50">{g.game_date}</span>
                </span>
                {has && <span className="font-mono text-lg tabular-nums">{scouting ? `${g.opp_score}-${g.our_score}` : `${g.our_score}-${g.opp_score}`}</span>}
                {g.kind !== "game" && <span className="chip">{g.kind}</span>}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  <span className={`chip ${hasTally ? "border-win/30 text-win" : ""}`}>{hasTally ? "Tally ✓" : "No Tally"}</span>
                  <span className="chip">{clips} clips</span>
                  <span className={`chip ${g.film_status === "ready" ? "border-accent/40 text-accent" : g.film_status === "error" ? "border-loss/40 text-loss" : ""}`}>
                    {FILM_LABEL[g.film_status] ?? g.film_status}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="card py-3">
      <p className="label">{label}</p>
      <p className={`font-mono text-2xl font-bold tabular-nums ${accent ? "text-accent" : ""}`}>{value}</p>
    </div>
  );
}
