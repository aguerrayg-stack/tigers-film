import { redirect } from "next/navigation";
import { getSession } from "@/lib/supabase/server";
import { createTeam } from "./actions";

export default async function Home() {
  const { user, team } = await getSession();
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

  redirect("/scouting"); // the scout room is where the app opens
}
