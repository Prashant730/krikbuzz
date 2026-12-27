# Krikbuzz Live — Progress

## Completed Phases
- [x] **Phase 1: Setup and contracts** — pnpm workspace (`apps/web`, `apps/api`, `packages/shared`), strict TS (`5.9.3`), ESLint 10 flat config (`typescript-eslint` 8 type-checked), Vitest 5, GitHub Actions CI, `.env.example`, `AGENTS.md`, and complete Zod v4 contract schemas + tests in `packages/shared`.

- [x] **Phase 2: Design system and layout** — Tailwind v4 CSS tokens with light/dark themes (`localStorage` + system fallback), `Button`/`Card` primitives, responsive app shell from `360px` (mobile bottom tabs + desktop header tabs) for Live, Predict, Chat, Ask, Leaders, Login, Signup, `App.test.tsx`, and Playwright + `@axe-core/playwright` E2E checks (0 overflow, 0 violations in light & dark at 360px and 1280px).

- [x] **Phase 3: Auth and live UI** — Login and Signup forms (`react-hook-form` + Zod v4 resolver), `AuthProvider`, `Scoreboard` (runs, wickets, overs, run rate, target, required rate, result), virtualised `BallFeed` (`react-virtuoso`) with commentary and `aria-live="polite"` announcer, MSW v3 handlers/fixtures, tests for form errors, loading, empty, long names, and `aria-live` updates.

- [x] **Phase 4: Remaining UI** — Built `PredictPage`, `LeadersPage`, `ChatPage`, `AskPage`, `ConnectionBanner`, `useOnlineStatus`, and HTTP error formatting (401/409/422/429). Verified loading, empty, error, offline, reconnecting, locked prediction, plain-text XSS-safe chat, keyboard navigation, and axe + 360px layout across all routes.

- [x] **Phase 5: Cricket rules engine** — Pure `applyBall(state, ball)`, `replayBalls`, `startSecondInnings`, `getEligibleBowlers`, `toScoreSummary`, `calculateRunRate`/`formatOvers` and fictional squads (`TEAM_A` Mumbai Meteors, `TEAM_B` Bengaluru Bolts) in `packages/shared`. Tested all rules (wide, no-ball, bye, leg bye, strike swaps, free hit, run out, caught/bowled/lbw/stumped, max 4 overs & no consecutive overs, all out, 20 overs, target reached, tie, run rate 0).

- [x] **Phase 6: Client logic** — Built persisted Zustand `useAuthStore` (with `authNotice`), `apiRequest` (auto-logout on HTTP 401 when token was sent), pure `mergeBalls` (dedup, sort out-of-order, gap detection, cycle reset) + `buildWsUrl`, `useLiveMatch` (`partysocket/ws` URL rebuild on reconnect, gap HTTP refill, 2s polling fallback after repeated failures), and wrapped app in `QueryClientProvider`. Tested duplicate, out-of-order, gap, reconnect, polling, cycle reset, and 401 logout.

- [x] **Phase 7: Database** — Prisma 6.19.3 schema (`User`, `Match`, `Ball`, `Commentary`, `Prediction`, `ChatMessage`, `Summary`) with unique constraints (`email`, `(matchId,seq)`, `(userId,matchId,cycle,innings,over)`), generated PostgreSQL migration SQL (`0001_init`), idempotent `seedDatabase` from env, and `pruneOldCycles` retaining the last 50 cycles (keeping all Predictions intact for cumulative leaderboard). Tested against real PostgreSQL DDL via `@electric-sql/pglite` (duplicate `23505` rejections, double seed, 50-cycle cutoff).

- [x] **Phase 8: API base and first deploy** — Express 5 server (`apps/api/src/app.ts`) with `/api/health`, Helmet CSP, `64kb` body limit, Pino redacted logging, Zod validation middleware, safe JSON error handler (zero stack traces), graceful `SIGINT`/`SIGTERM` shutdown, SPA static serving of `apps/web/dist`, plus `Dockerfile` and `railway.json` (`sleepApplication: false`). Live host deployment requires user host credentials/env.

- [x] **Phase 9: Auth and roles** — JWT auth (`HS256`), `requireAuth`, `requireRole`, `/api/auth/signup` (lowercased email, password 8+, ignores client `role`, `409` duplicate, no `passwordHash`), `/api/auth/login` (identical `401` for wrong email or password, `rate-limiter-flexible` 429 rate limit), Vite dev proxy `/api` & `/ws`, wired into `apps/api/src/index.ts`.

- [x] **Phase 10: Simulator** — Deterministic `seedrandom("${seed}:${innings}:${deliveryIndex}")` generator with exact outcome & wicket weights, free-hit guard, DB restore via `replayBalls`, single `PQueue({ concurrency: 1 })` queue for timer + manual ticks, pause-and-retry on DB failure, cycle rollover (`cycleStartSeq` advances, `seq` never resets, calls `pruneOldCycles`), and admin `POST /api/matches/:id/simulate`. Tested determinism, restart recovery, concurrency dedup, DB failure retry, two full cycles, and invalid outcome 400.

- [x] **Phase 11: Match endpoints** — Added `GET /api/matches` (derived live `score`, `cycleStartSeq`, `lastSeq` from persisted balls) and `GET /api/matches/:id/balls?since=<seq>` (strict query validation, missing defaults to `0`, invalid `400`, unknown match `404`, strictly ascending `seq` order).

- [x] **Phase 12: WebSocket hub** — `ws`-based `WsHub` (`/ws?matchId=<id>&since=<seq>`): subscribe-and-buffer replay with duplicate-ball drop, live-only when `since` omitted, 30s ping/pong sweep dropping dead sockets and >1 MB buffered clients, close code `4404` for unknown match. Tested ball-during-replay, reconnect gaplessness, and 50 concurrent clients receiving balls within 1s (<150ms).

- [x] **Phase 13: Predictions and leaderboard** — `scoring.ts` (`0-5`/`6-10`/`11+` exact 10 / adjacent 3 / else 0, `getAllowedPredictionTarget`, cumulative `buildLeaderboard`), `routes/predictions.ts` (ball-queue lock check, duplicate 409, `recoverUnscoredOvers` + void shortened over), and `predictions-repo.ts` (transactional idempotent `pending`-guarded scoring). Tested 5/6/10/11 boundaries, late 409, two-tab race → 1 row, void over, rescoring no-op, and leaderboard broadcast.

- [x] **Phase 14: Chat and moderation** — Ordered pipeline: `5/10s` rate limit (`429`), length `1–300`, normalisation (whitespace, zero-width, leetspeak, repeats), `obscenity` + Hinglish list, `lru-cache`, Groq moderation (`3s` timeout, local fallback on AI failure), `422` never stored/sent, plus `mergeChatMessages` dedup wired into `ChatPage`. Tested sixth message, disguised/Hinglish abuse, `"Kohli killed it"` allowed, AI down, cache hit, and dedup.

- [x] **Phase 15: AI commentary** — `CommentaryService` with 12-ball batch pre-generation, SHA-256 ball-data hash LRU cache, Groq (`reasoning_effort: "low"`) → Gemini → template chain, `opossum` circuit breakers, `3s` timeout, exponential `429` backoff, token logging, strict line validation (≤15 words, rejects numbers/names not in ball data), and non-blocking `getCommentaryNow` (template now, AI async). Tested batching, cache reuse across cycles, validation, timeout, 429 backoff, breaker, and non-blocking miss.

- [x] **Phase 16: Ask the match** — Keyword-first + strict `{intent,player}` LLM fallback classifier covering all 14 intents (`score`, `run_rate`, `target`, `required_rate`, `top_scorer`, `top_wicket_taker`, `batter`, `bowler`, `fours`, `sixes`, `extras`, `last_over`, `last_wicket`, `partnership`), fixed-sentence code computation, prompt-injection & prediction refusals, and per-user `429` rate limit. Tested all 14 intents, ties, unknown player, no data, `"Who will win?"`, prompt injection, AI down, and rate limiting.

- [x] **Phase 17: Innings summary** — `SummaryService` (`summary.ts`, `summary-repo.ts`): code extracts 3 highlights (top score, best bowling, biggest over); AI only phrases them with 3s timeout and template fallback; single-flight + unique `(matchId, cycle, innings)` guarantees once-only generation. Tested all out, chase won, AI down, and no duplicates.

- [x] **Phase 18: Redis scaling** — `RealtimeBus` (`apps/api/src/realtime/bus.ts`): single-instance `InMemoryRealtimeBus` when `REDIS_URL` is unset, `RedisRealtimeBus` pub/sub (`ioredis`) for balls/chat/leaderboard/summary, shared `RateLimiterRedis` with `insuranceLimiter`, `SIMULATOR_ENABLED` guard, and automatic DB refill on Redis restart/gap. Tested multi-instance fan-out and zero-gap Redis restart recovery.

- [x] **Phase 19: Bonus** — PWA manifest & service worker (`vite-plugin-pwa`), offline scorecard snapshot with `"Last updated"` timestamp (`offline-cache.ts` + `LivePage.tsx`), opt-in wicket push (`WicketPushService` removing expired `404`/`410` subscriptions + `WicketPushButton.tsx` handling denied permission), and Web Speech API `VoiceAskButton.tsx` (hidden when unsupported) wired into `AskPage.tsx`.

- [x] **Phase 20: QA and delivery** — Wired full server (`apps/api/src/server.ts`, `index.ts`), added full API + WS contract test suite (`contract.test.ts` including 50 concurrent WS clients in 363ms and all 5 WS message types), Playwright full user-flow E2E (`signup → watch → predict → chat → ask` + axe), `E2E_BASE_URL` support in `playwright.config.ts`, secret scan (0 hits), and comprehensive `README.md`. Live deployment requires user host credentials/env.

## Upcoming Phases
(All 20 phases complete locally; live host deploy & live-link verification require user host credentials/env.)

## Decisions Log
- **Project directory**: Created at `d:\krikbuzz-live` so the repo does not mix with unrelated folders in `d:\`.
- **TypeScript version**: Pinned `typescript@^5.9.3` (not 7.x) for `typescript-eslint` (`>=4.8.4 <6.1.0`) compatibility.
- **Zod version**: Used `zod@^4.6.7` (supported by `@hookform/resolvers` `^3.25.0 || ^4.0.0`) with `z.email()` and `z.iso.datetime()`.
- **Ball `ball` field**: Represents completed legal ball count in the current over after the delivery (`1..6` for legal balls; `0..5` for a wide/no-ball bowled before the next legal ball), paired with `isLegal`.
- **`BallsQuerySchema` / `WsQuerySchema`**: Strict non-negative integer parsing (`/^\d+$/` or integer number); missing/empty `since` maps to `0` for HTTP replay and `undefined` (live only) for WebSocket.
- **Signup validation**: Emails trimmed and lowercased; unknown properties (such as `role`) are stripped by Zod.
- **Local Postgres**: PostgreSQL 18 service (`postgresql-x64-18`) is installed and running locally for Phase 7+.
- **Design system & routing**: Used `react-router` v8, Tailwind CSS v4 CSS-first `@theme inline` tokens, `class-variance-authority`/`clsx`/`tailwind-merge` UI primitives, and `sonner` toasts synced to theme. High-contrast emerald primary (`#047857` light / `#10b981` dark) verified with `@axe-core/playwright`.
- **Vitest projects**: Split root `vitest.config.ts` into `node` (`packages/*`, `apps/api`) and `web` (`jsdom` + `@testing-library/jest-dom/vitest`).
- **MSW v3**: Uses `onUnhandledFrame: "bypass"` (renamed from `onUnhandledRequest` in v3).
- **Prisma version & DB testing**: Pinned `prisma`/`@prisma/client` to `6.19.3` (avoiding 8.x/7.x mismatch). Local Postgres 18 requires user credentials in `apps/api/.env` (`DATABASE_URL`); automated DB schema tests run the real `0001_init/migration.sql` via `@electric-sql/pglite`.
- **50-cycle retention**: `pruneOldCycles` deletes `Ball`, `Commentary`, and `Summary` rows older than the last 50 cycles while preserving `Prediction` rows so leaderboard totals span all cycles.
- **UI redesign (`KrikbuzzUI.tsx` / `krikbuzz-ui.css`)**: Replaced the earlier Tailwind/shadcn UI with `apps/web/src/ui/KrikbuzzUI.tsx`, `krikbuzz-ui.css`, and `mappers.ts` matching the navy/red/amber Barlow reference (`color-scheme: dark`, `"This chase"` sidebar card with wickets in hand, balls left, quick nav links, and `WicketPushButton`, `Wd`/`Nb`/`B`/`Lb` extra ball badges, `(over-1).ball` labels, `Predict`/`Chat`/`Ask`/`Leaders`/`Login`/`Signup`). Deleted unused old UI components and styles. Updated Helmet CSP in `apps/api/src/app.ts` to allow Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`).
