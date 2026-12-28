# Hoop Roulette 0.17.1 — test setup

Guest play works without configuration. The account controls are hidden until configured.
One Google account has one private manual backup. Restoring replaces scores, achievements,
career statistics and favorites. In-progress boards, Daily eligibility and logs remain local.
These backups are not proof of a ranked score.

1. Create a dedicated project at https://supabase.com/dashboard/new. Store its database password privately.
2. Run [the migration](../supabase/hoop_saves.sql) in SQL Editor once. Use a fresh database.
3. Follow [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
   Create a Google web client. Register the exact Supabase callback shown under Authentication → Providers → Google.
   Enter its client ID and secret **only** in that provider's settings. Enable Google; add your tester account in Google if needed.
4. Under Authentication → URL Configuration allow the exact site root
   https://hoop-roulette-web.andybahk.chatgpt.site/ and any dedicated test origin including its trailing slash.
5. In browser/cloud-config.js supply the project URL and **publishable** key only. Never commit a secret or service role key.
6. Build with python -m scripts.build_browser browser/dist and run node browser/test-cloud.cjs and node browser/test-engine.cjs.
7. On a test origin, use Scores & stats → Cloud saves. Verify login and cancellation in Chrome and mobile Safari.
   Back up from one browser, restore into a clean second browser with the same account.
   Verify that a different account cannot read or update the first user's row, and anonymous requests have no access.
   Check concurrent saves reject stale revisions. Test sign-out (local guest data remains on device).
   Keep disabled until these live tests pass. Before production, review provider consent, privacy and account data removal.
