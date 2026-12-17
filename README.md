# Tigers Film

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
4. The Mac cuts every clip and uploads it. Clips play on any phone; playlists auto-advance.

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
Sign up, create the team, and copy the Team ID from the Roster page.

### 3. Mac engine
```
brew install ffmpeg pipx
pipx install ./engine
tigers-engine setup            # Supabase URL, secret key, Team ID
tigers-engine install-service  # starts now and at every login
```
The secret key stays in `~/.tigers-film/engine.env` (readable only by you) and is never put in the app. Log: `~/.tigers-film/logs/engine.log`. On Apple Silicon the engine uses the Mac's hardware H.264 encoder.

## Local development
```
npx supabase start          # local database, auth and storage (Docker)
cd web && cp .env.example .env.local && npm install && npm run dev
pipx install -e ./engine && TIGERS_ROOT=/tmp/tf tigers-engine once
```

## Roadmap
1. ✅ Upload, film on the Mac, game list, Tiger Tally import, clips, playlists (this build)
2. Made-basket clips matched to the Tally scoring order, with a coach confirm screen
3. Overlays on real film
4. Player tracking (YOLO26 + ByteTrack, Core ML on the Mac) and a 2D court map
5. Play-type and defensive tags, shot charts
6. Scouting report, halftime report, player homework, film search (Claude)

The schema already has the `events`, `event_tags`, `possessions` and `annotations` tables these phases fill.
