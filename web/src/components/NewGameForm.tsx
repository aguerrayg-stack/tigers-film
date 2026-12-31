"use client";

import { useState } from "react";
import { createGame } from "@/app/actions";
import TodayInput from "./TodayInput";

/** Film of a team we scout. */
export default function NewGameForm() {
  const [scouted, setScouted] = useState("");
  const them = scouted.trim() || "that team";
  return (
    <>
      <form action={createGame} className="grid grid-cols-2 gap-3">
        <input type="hidden" name="kind" value="scouting" />
        <div>
          <label className="label" htmlFor="opponent">Team you&apos;re scouting</label>
          <input id="opponent" name="opponent" className="input" placeholder="McAllen" value={scouted} onChange={(e) => setScouted(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="other_team">Who they played</label>
          <input id="other_team" name="other_team" className="input" placeholder="Weslaco" required />
        </div>
        <div><label className="label">Date</label><TodayInput name="game_date" /></div>
        <div>
          <label className="label" htmlFor="location">Where {them} played</label>
          <select id="location" name="location" className="input"><option value="home">Home</option><option value="away">Away</option><option value="neutral">Neutral</option></select>
        </div>
        <div><label className="label" htmlFor="score_a">Final: {them}</label><input id="score_a" name="opp_score" type="number" min={0} className="input" /></div>
        <div><label className="label" htmlFor="score_b">Final: other team</label><input id="score_b" name="our_score" type="number" min={0} className="input" /></div>
        <p className="col-span-2 muted">The final score helps your Mac tell which side of the scoreboard is {them}. Use the same team name each time, so their games stay together.</p>
        <div className="col-span-2"><label className="label" htmlFor="notes">Notes</label><textarea id="notes" name="notes" className="input" rows={2} /></div>
        <div className="col-span-2"><button className="btn">Add this film</button></div>
      </form>
      <p className="mt-3 muted">Next you&apos;ll pick the film from your Mac. No Tiger Tally needed.</p>
    </>
  );
}
