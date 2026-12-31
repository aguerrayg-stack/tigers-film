import { clearNextGame, setNextGame } from "@/app/actions";
import { fmtDate } from "@/lib/season";
import TodayInput from "./TodayInput";

/** When we play this team. The scout room opens on the soonest one. */
export default function NextGame({ team, back, next }: { team: string; back: string; next?: { id: string; game_date: string; location: string | null } }) {
  return (
    <details className="room-next">
      <summary>{next ? "Change" : "Set our game date"}</summary>
      <div>
        <form action={setNextGame}>
          <input type="hidden" name="opponent" value={team} /><input type="hidden" name="back" value={back} />
          {next && <input type="hidden" name="old" value={next.id} />}
          <p className="mb-2">When we play {team}. The scout room opens on the soonest game.</p>
          <div className="flex gap-2">
            <TodayInput name="game_date" />
            <select name="location" aria-label="Where we play" className="input" defaultValue={next?.location ?? "home"}><option value="home">Home</option><option value="away">Away</option><option value="neutral">Neutral</option></select>
          </div>
          <button className="btn mt-3">Save</button>
        </form>
        {next && (
          <form action={clearNextGame} className="mt-2">
            <input type="hidden" name="id" value={next.id} /><input type="hidden" name="back" value={back} />
            <button className="py-1 text-base text-white/70 underline underline-offset-4 hover:text-white">Take off {fmtDate(next.game_date)}</button>
          </form>
        )}
      </div>
    </details>
  );
}
