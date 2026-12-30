import { getSession } from "@/lib/supabase/server";
import { seasonFor } from "@/lib/season";
import { TeamTabs } from "@/components/ScoutTabs";
import { addPlayer, removePlayer } from "../actions";

export const metadata = { title: "Roster" };

export default async function Roster() {
  const { supabase, team, role } = await getSession();
  if (!team) return null;
  const season = seasonFor(new Date());
  const { data } = await supabase.from("players").select("id, jersey_number, name, position")
    .eq("team_id", team.id).eq("season", season).eq("is_opponent", false);
  const players = (data ?? []).sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="lg:col-span-2"><TeamTabs at="roster" /></div>
      <div>
        <h1 className="mb-1 text-2xl font-bold">Roster <span className="muted">{season}</span></h1>
        <p className="mb-4 muted">Tally lines link to players by jersey number.</p>
        {role === "coach" && <p className="mb-4 text-xs text-white/50">Team ID for the Mac engine setup: <span className="font-mono select-all">{team.id}</span></p>}
        <table className="w-full text-sm card">
          <tbody>
            {players.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="w-12 py-2 font-mono">#{p.jersey_number}</td><td>{p.name}</td><td className="muted">{p.position}</td>
                <td className="text-right">{role === "coach" && (
                  <form action={removePlayer}><input type="hidden" name="id" value={p.id} /><button className="text-xs text-white/50 hover:text-red-400">remove</button></form>
                )}</td>
              </tr>
            ))}
            {!players.length && <tr><td className="muted">No players yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {role === "coach" && (
        <form action={addPlayer} className="card h-fit space-y-3">
          <h2 className="font-semibold">Add player</h2>
          <input type="hidden" name="season" value={season} />
          <div className="flex gap-2">
            <input name="jersey_number" className="input w-20" placeholder="#" required />
            <input name="name" className="input" placeholder="Name" required />
          </div>
          <input name="position" className="input" placeholder="Position (optional)" />
          <button className="btn">Add</button>
        </form>
      )}
    </div>
  );
}
