# Hoop Roulette web beta — Account & progress

Google sign-in supports manual backups and automatic saves after completed games on linked devices. Restoring replaces local scores, achievements, career statistics and favorites. Private backups exclude active boards and logs. Ranked runs use separate server records; restoring a backup cannot create a ranked score.

For a new environment only:

1. Create a dedicated project at https://supabase.com/dashboard/new. Store its database password privately.
2. Run [the migration](../supabase/hoop_saves.sql) in SQL Editor once. Use a fresh database.
3. Follow [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
   Create a Google web client. Register the exact Supabase callback shown under Authentication → Providers → Google.
   Enter its client ID and secret **only** in that provider's settings. Enable Google; add your tester account in Google if needed.
4. Under Authentication → URL Configuration set Site URL to https://hoop-roulette.onrender.com and add https://hoop-roulette.onrender.com/ to Redirect URLs for production. Use the corresponding origin for a separate test environment.
5. In browser/cloud-config.js supply the project URL and **publishable** key only. Never commit a secret or service role key.
6. Build with python -m scripts.build_browser browser/dist and run node browser/test-cloud.cjs and node browser/test-engine.cjs.
7. On a test origin, use Scores & stats → Account & progress. Verify login and cancellation in Chrome and mobile Safari.
   Back up from one browser, restore into a clean second browser with the same account.
   Verify that a different account cannot read or update the first user's row, and anonymous requests have no access.
   Check concurrent saves reject stale revisions. Test sign-out (local guest data remains on device).
   Before production, review provider consent, privacy and account data removal.
