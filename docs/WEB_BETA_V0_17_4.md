# Hoop Roulette web beta v0.17.4

**31 December 2026 · [Play the public beta](https://hoop-roulette.onrender.com/) · [GitHub release commit](https://github.com/andyb33/Hoop-Roulette/commit/60ecf02edb7351033624a47be6ea28d3d4c472d1)**

Sign in before the first spin to play ranked. Guest games and games started before the upgrade can still be shared. Open **Scores & stats → Leaderboards** to see standings or **Share / post** to submit a completed ranked game.

**Still to verify live:** Start a fresh signed-in Unlimited game, check for Ranked after the first spin, finish and post, then inspect the scorecard. Check turn latency and resume the same Daily on a second device.

Daily allows one ranked run per account per KST day. It resets at midnight. Daily standings add posted scores over the selected period; Unlimited keeps each player’s best score. Both show today, week, month and all time. The top 100 refresh every 30 minutes while open. Today’s Daily picks stay hidden until midnight. Sharing omits rank and player names.

## Changes

- **0.16.3** — Startup recovery for the 53-season loading screen.
- **0.17.0** — Classic became Unlimited. Daily uses a shared draw sequence for each KST date.
- **0.17.1** — Google sign-in, private progress backups and the No Empty Boxes correction (all 14 scores must be positive).
- **0.17.2** — Public Render beta, header sign-in, Account & progress and automatic backup on linked devices.
- **0.17.3** — Daily and Unlimited leaderboards, clickable scorecards and rank-free sharing. ND posted 392 in the live Unlimited test.
- **0.17.4** — Supabase validates ranked spins, keeps, rerolls, player eligibility and scoring. The browser submits a run ID and nickname. Existing beta scores remain.

## Ranked deployment

For a fresh environment configure [accounts](cloud-saves.md), apply [leaderboard.sql](../supabase/leaderboard.sql), deploy [hoop-turn](../supabase/functions/hoop-turn/index.ts) and apply [ranked.sql](../supabase/ranked.sql) before deploying the web build. Do not rerun these migrations on the live project. The SQL test file is for disposable databases only.

Render hosts the browser build and player pool. Supabase hosts the turn function separately. Keep its bundled engine in sync with browser/engine.js and redeploy the function when changing rules. Check its allowed origin and pool URL if changing hosts. Keep service credentials server-side.

Ranked runs use conditional writes so concurrent requests cannot advance the same turn twice. Shared Daily draws can still be scouted. Scores posted before v0.17.4 were not retroactively validated.

## Planned releases

- **0.18.0** — Compare 3–5 distinct desktop and mobile prototypes before choosing a design. Give Leaderboards a direct entry point and make ranked status clear before play.
- **0.18.1** — Polish controls, transitions, sound and visual feedback.
- **0.19.0** — Broader beta testing, performance checks and balancing.
- **1.0.0** — Official launch and promotion.
- **1.1.0** — Unlimited multiplayer, including private 1v1. Explore AI opponents.
- **1.2.0** — Random draft for rebuilds: five starters, five reserves, bonuses and penalties.
