# War Room

Game film, Tiger Tally stats and clips for the Mercedes Tigers, for any game.

| Part | What it does | Where it runs |
|---|---|---|
| `web/` | Coach app (Next.js 16): games, film status, Tiger Tally import, box score, clips, playlists, roster | Vercel (free) |
| `supabase/` | Database schema, access rules and storage buckets | Supabase (free) |
| `engine/` | Watches the film inbox on the Mac, cuts clips with FFmpeg, uploads them | Albert's Mac |

Full game film stays on the Mac. Only clips (each under 50 MB, the Supabase Free limit) and small thumbnails go to the cloud.

## How a game gets in

1. **Add game** in the app (date, opponent, score).
2. **Import the Tiger Tally** CSV box score. Columns are matched automatically (`PTS`, `FG` as `5-11` or `FGM`/`FGA`, `3PM`, `OREB`, ...) and can be changed before saving. The Tally is the source of truth for stats; the app warns when its points don't match the final score. Old Tiger Film Room coach-cuts JSON files import too, as clips plus a playlist.
3. **Drop the film** into `~/Movies/Tigers Film/Inbox` on the Mac. Film split in parts (1st half, 2nd half)? Run `tigers-engine join <part1> <part2> --name "McAllen 2026-12-10"` to put one joined file in the inbox. It shows up in the game's Film panel within a minute. Pick it and press **Use**.
4. The Mac reads the scoreboard in the film and turns every score change into a made-basket clip (see below), then cuts every clip and uploads it. Clips play on any phone; playlists auto-advance.
5. In **Made baskets**, watch each clip and pick who scored. The Tally suggests the players who still have makes of that kind left (a 3 only suggests players with threes). **Make player playlists** builds one playlist per scorer.

## Made baskets from the scoreboard

The film has a picture of the gym's LED scoreboard in the bottom-left corner. The engine samples it twice a second (`engine/tigers_engine/scoreboard.py`), reads the HOME and AWAY scores and the period off the seven-segment digits, drops misreads (scores only go up), and makes an event for each change: when, which team, +1/+2/+3, and the score after. No Tally timing is used, so a late Tally clock doesn't matter. Which side is us comes from the final score, or home/away.

- The clip runs from about 10 s before the scoreboard changes to 3 s after (15 s before for a free throw, so both attempts show).
- When the scoreboard was dark for a while before a change, the clip widens to cover the gap (up to 30 s) and is flagged `!`. After a dark stretch over 30 s it starts where the board went dark (40 s long). **Basket is earlier** on the confirm screen re-cuts a clip 15 s sooner.
- The confirm screen asks what happened: a +1 is "made 1, missed 1" or "made, no miss"; a +2 can be 2 of 2 free throws; a +3 can be an and-one. A +4 means two scores landed in one gap: **Split** makes it two baskets, and the second gets its own clip 5 s longer.
- A streamed game with a printed score graphic (`graphic.py`, so far the RSLN one) is recognised first. Someone updates that graphic by hand, 3 to 14 s after the basket, so its clips run from about 21 s before the change until just before it. A screen recording can shift or stretch the graphic: it is found by its red clock box. If the graphic stays on the same quarter after the clock starts over, the quarter moves on by itself.
- A film with the scoreboard somewhere else: set `games.scoreboard` to a JSON layout (see `Layout` in `scoreboard.py`).

Tested on Tigers at McAllen (12/10): 54 score changes, final 56-53, every quarter total matches the Tally.

## Scorers from the film

**Read scorers from film** (under Made baskets) has the Mac read who scored when neither the Tally nor the scoreboard says, mostly for opponents. For each basket from the field, `engine/tigers_engine/scorers.py` finds the ball and the rim in the seconds before the score changed, follows the ball back to the last player who held it, and reads that player's jersey number on every clear view.

- Opponent baskets it is sure about are filled in (**Undo** takes one back for good). The rest, and all of ours, show as "Film: #12, best guess" for the coach to confirm.
- Free throws, +4s and baskets after a dark scoreboard are skipped.
- On a streamed game with a late score graphic, type in the opponent's roster first: without one, every read stays a suggestion.
- It takes a minute or two per basket, so it runs behind other jobs and picks up where it left off after a restart. It uses the Mac's graphics chip only if that gives the same answers as the processor.
- If the box score lists at least 5 players for a side, only their numbers count.

Field goals named correctly with the roster given (engine 0.6.8), on two games its models had never seen: 52 of 66. On 135 baskets from five games: 102 right, 11 left blank, and 68 of 75 right when sure. Those three other games were partly used to teach the older model, so expect a little less on a new one.

## Missed shots from the film

**Find missed shots** (game page, Setup) has the Mac watch both hoops through the whole game (`shots.py`), then sorts what it saw (`misses.py`). It needs the made baskets first: a miss is a shot with no score change after it. The clips are on the Film tab under **Missed**.

- A shot counts when the ball gets above the rim and comes down at it. Blocked shots and putbacks tried within a second or two of another miss are the ones it leaves out most.
- **Team**: by the hoop, which each made basket gives away. The teams switch once, at halftime.
- **Free throws**: the game clock is stopped while they are shot. When the clock can't be read, the ball's path from the line decides.
- **Fouls**: a miss followed by a stopped clock and free throws at that hoop gets a note, because a fouled miss isn't a missed shot in the box score.
- If one team's score is cut off in the film, only the misses of the team whose score shows are listed.
- **Shooter**: read from the jersey as a suggestion. One tap on a number says who missed it, or the coach can change the team, or press **Not a missed shot**. Those stay as they are when the job runs again; so do tagged ones.
- Every tap on a number is a training label for the jersey reader: it is saved with the film time, next to what the film read. `tigers-engine export-labels` writes them out.
- **Rebounds**: the team, off or def, is filled in only when the film makes it plain: another shot at the same hoop within 7 seconds, or the camera going to the other end. The coach can change it, mark no rebound and add the player. If the game has a Tally that says something else, both answers show and the coach picks; neither one wins by itself. The rule can't tell when nobody got a rebound (a steal, out of bounds). When the team in white got it, `rebounders.py` reads the player's number as a suggestion (17 of 18 right on one game; dark jerseys were right only about half the time, so those stay blank).
- It watches a minute of film at a time and picks up where it left off after a restart.

Checked against Hudl's shot chart: Weslaco High (never seen before) 100 of 109 shots found, 54 of 62 misses, and about 6 of 141 finds weren't shots. Weslaco East, start to finish with makes taken out: 37 of 46 misses listed, no wrong teams, one make listed as a miss. Weslaco High (only Weslaco's score is in the picture): 23 of its 29 misses, one make listed as a miss.

Rebounding team, checked against Hudl on the two games the rule was set on: 68 of 70 answers right, 22 misses left blank. On a game it had never seen, against a Tally: 35 of 36 right, 7 left blank.

The models are in `engine/tigers_engine/models`: `rim` (ball and hoop, any picture size), `ball` and `numbers` were trained for this project, `pose` is Ultralytics YOLO11s-pose. All three build on Ultralytics YOLO11 (AGPL-3.0).

## Setup

### 1. Supabase
1. Create a free project at supabase.com.
2. Apply the schema, either with the CLI:
   ```
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
   or by pasting `supabase/migrations/*.sql` into the SQL editor.
3. Authentication > URL Configuration: set the Site URL to the app's address.

### 2. Coach app (Vercel)
Import this repo in Vercel with root directory `web` and these environment variables (Project Settings > API Keys in Supabase):
```
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```
Sign up, create the team, and copy the Team ID from the bottom of any film's Setup page.

### 3. Mac engine
```
brew install ffmpeg pipx
pipx install ./engine
tigers-engine setup            # Supabase URL, secret key, Team ID
tigers-engine install-service  # starts now and at every login
```
Update the engine later with `uv tool install --force --refresh "git+https://github.com/aguerrayg-stack/tigers-film#subdirectory=engine"` and then `tigers-engine install-service` again to restart it. If the internet drops, the engine waits and carries on when it is back (`network.py`).
The secret key stays in `~/.tigers-film/engine.env` (readable only by you) and is never put in the app. Log: `~/.tigers-film/logs/engine.log`. On Apple Silicon the engine uses the Mac's hardware H.264 encoder.

## Local development
```
npx supabase start          # local database, auth and storage (Docker)
cd web && cp .env.example .env.local && npm install && npm run dev
pipx install -e ./engine && TIGERS_ROOT=/tmp/tf tigers-engine once
```

## Roadmap
1. ✅ Upload, film on the Mac, game list, Tiger Tally import, clips, playlists (this build)
2. ✅ Made-basket clips found on the scoreboard, Tally-suggested scorers, coach confirm screen, player playlists
3. Overlays on real film
4. Player tracking (YOLO26 + ByteTrack, Core ML on the Mac) and a 2D court map
5. Play-type and defensive tags, shot charts
6. Scouting report, halftime report, player homework, film search (Claude)

The schema already has the `events`, `event_tags`, `possessions` and `annotations` tables these phases fill.
