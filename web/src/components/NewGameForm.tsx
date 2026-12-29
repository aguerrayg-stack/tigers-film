"use client";

import { useState } from "react";
import { createGame } from "@/app/actions";
import TodayInput from "./TodayInput";

/** One of our games, or scouting film of two other teams. */
export default function NewGameForm({ start = "game" }: { start?: "game" | "scouting" }) {
  const [kind, setKind] = useState<string>(start);
  const [scouted, setScouted] = useState("");
  const scouting = kind === "scouting";
  const them = scouted.trim() || "that team";
  return (
    <>
      <form action={createGame} className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="label" htmlFor="kind">Type</label>
          <select id="kind" name="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="game">Our game</option><option value="scrimmage">Our scrimmage</option><option value="scouting">Scouting film (two other teams)</option>
          </select>
        </div>
        <div className={scouting ? "" : "col-span-2"}>
          <label className="label" htmlFor="opponent">{scouting ? "Team you're scouting" : "Opponent"}</label>
          <input id="opponent" name="opponent" className="input" placeholder="McAllen" value={scouted} onChange={(e) => setScouted(e.target.value)} required />
        </div>
        {scouting && (
          <div>
            <label className="label" htmlFor="other_team">Who they played</label>
            <input id="other_team" name="other_team" className="input" placeholder="Weslaco" required />
          </div>
        )}
        <div><label className="label">Date</label><TodayInput name="game_date" /></div>
        <div>
          <label className="label" htmlFor="location">{scouting ? `Where ${them} played` : "Where"}</label>
          <select id="location" name="location" className="input"><option value="home">Home</option><option value="away">Away</option><option value="neutral">Neutral</option></select>
        </div>
        <div><label className="label" htmlFor="score_a">{scouting ? `Final: ${them}` : "Our score"}</label><input id="score_a" key={`a${kind}`} name={scouting ? "opp_score" : "our_score"} type="number" min={0} className="input" /></div>
        <div><label className="label" htmlFor="score_b">{scouting ? "Final: other team" : "Their score"}</label><input id="score_b" key={`b${kind}`} name={scouting ? "our_score" : "opp_score"} type="number" min={0} className="input" /></div>
        {scouting && <p className="col-span-2 muted">The final score helps your Mac tell which side of the scoreboard is {them}.</p>}
        <div className="col-span-2"><label className="label" htmlFor="notes">Notes</label><textarea id="notes" name="notes" className="input" rows={2} /></div>
        <div className="col-span-2"><button className="btn">{scouting ? "Create scouting game" : "Create game"}</button></div>
      </form>
      <p className="mt-3 muted">{scouting ? "Next you'll pick the film from your Mac. No Tiger Tally needed." : "Next you'll import the Tiger Tally file and pick the film from your Mac."}</p>
    </>
  );
}
