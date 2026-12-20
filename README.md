# Ponyo-sarvam

A data-only Clash of Clans API collector for clan #2C89UQJ8P.

## Data collected
- Clan profile and clan snapshots.
- Current member roster, joins/leaves and member snapshots.
- Full player profiles and snapshots: troops, heroes, hero equipment, spells, achievements, leagues, trophies, donations, war stars and capital contributions.
- Current war, historical war-log summaries, current CWL group and available CWL round details.
- Capital Raid Weekend summaries, per-player attacks/loot and district-level attack-log summaries.
- Sync logs, database row-count checks and activity comparison views.

## API boundaries
The official API does not expose individual Capital Hall building-spend transactions. We store cumulative clan capital contributions and per-weekend player loot separately; neither is presented as exact building spend. War-log history can be summary-only; attack details are stored when the API provides them.

## Render Free web service + scheduled triggers
Deploy this repository as a Render **Free Web Service** with build command `npm install`, start command `npm start`, and health check path `/health`. The service listens on Render's `PORT` and binds to `0.0.0.0`.

Set these Render environment variables: `COC_API_TOKEN`, `COC_CLAN_TAG=#2C89UQJ8P`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a long random `PONYO_TRIGGER_TOKEN`. Never commit secrets.

The public `GET /health` endpoint is a lightweight keep-alive check for UptimeRobot. Protected `POST /run-sync` and `POST /run-audit` endpoints require `Authorization: Bearer <PONYO_TRIGGER_TOKEN>`; do not put the token in the URL. Only one collector job can run at a time.

The included GitHub Actions workflow triggers collection every 6 hours and a separate audit daily at 18:20 UTC (23:50 India time). Add repository Actions secrets `PONYO_SERVICE_URL` (the Render service base URL, without a trailing path) and `PONYO_TRIGGER_TOKEN` (the same value as on Render). Enable GitHub Actions and keep the workflow file on the default branch. Scheduled Actions can be delayed by GitHub during high load.

In UptimeRobot, create an HTTP(s) monitor for `https://<your-render-service>.onrender.com/health`, ideally at a 5-minute interval. It keeps the free service active but does not itself schedule collection or guarantee availability.

Commands: `npm start` (HTTP service), `npm run sync` (collection plus audit), and `npm run audit` (integrity audit only).

Apply supabase/migrations/202612200001_ponyo_sarvam_quality.sql to the connected Supabase project before the first run.