import { createGame } from "../../actions";
import TodayInput from "@/components/TodayInput";

export const metadata = { title: "Add a game" };

export default function NewGame() {
  return (
    <div className="mx-auto max-w-lg card">
      <h1 className="mb-4 text-xl font-bold">Add a game</h1>
      <form action={createGame} className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><TodayInput name="game_date" /></div>
        <div><label className="label">Opponent</label><input name="opponent" className="input" placeholder="McAllen" required /></div>
        <div>
          <label className="label">Where</label>
          <select name="location" className="input"><option value="home">Home</option><option value="away">Away</option><option value="neutral">Neutral</option></select>
        </div>
        <div>
          <label className="label">Type</label>
          <select name="kind" className="input"><option value="game">Game</option><option value="scrimmage">Scrimmage</option><option value="scouting">Scouting film (other teams)</option></select>
        </div>
        <div><label className="label">Our score</label><input name="our_score" type="number" min={0} className="input" /></div>
        <div><label className="label">Their score</label><input name="opp_score" type="number" min={0} className="input" /></div>
        <div className="col-span-2"><label className="label">Notes</label><textarea name="notes" className="input" rows={2} /></div>
        <div className="col-span-2"><button className="btn">Create game</button></div>
      </form>
      <p className="mt-3 muted">Next you&apos;ll import the Tiger Tally file and pick the film from your Mac.</p>
    </div>
  );
}
