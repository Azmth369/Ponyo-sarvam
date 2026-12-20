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

## Render environment variables
Set these as secrets on Render: COC_API_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Set COC_CLAN_TAG to #2C89UQJ8P. Never commit service-role keys or CoC tokens.

Commands: npm run sync (collection plus audit); npm run audit (integrity audit only).

Recommended Render schedules: collector every 6 hours; audit daily at 18:20 UTC (23:50 India time). Render cron schedules are UTC.

Apply supabase/migrations/202612200001_ponyo_sarvam_quality.sql to the connected Supabase project before the first run.