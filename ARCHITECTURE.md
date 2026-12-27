# Krikbuzz Live — Architecture

Krikbuzz Live is a pnpm monorepo (`packages/shared`, `apps/api`, `apps/web`) built for real-time T20 cricket delivery streaming, deterministic match state, grounded AI features, and transactional predictions.

## System Overview

```mermaid
flowchart LR
  Client["Web / PWA Client\n(React 19, Vite, partysocket/ws)"]
  API["Express 5 API + WS Hub\n(ws, helmet, pino)"]
  Sim["MatchSimulator Fleet\n(p-queue concurrency 1, seedrandom)"]
  DB[("PostgreSQL\n(Prisma 6)")]
  Bus["RealtimeBus\n(In-Memory or Redis pub/sub)"]
  AI["AI Providers\n(Groq -> Gemini -> Template,\nopossum breaker, 3s timeout)"]
  Push["Web Push\n(VAPID, web-push)"]

  Client -- "HTTPS REST /api/*" --> API
  Client <-- "WSS /ws?matchId&since" --> API
  Sim -- "1. Save Ball + Match" --> DB
  Sim -- "2. Publish event" --> Bus
  Bus --> API
  API -- "Replay / Read / Write" --> DB
  Sim -. "Async non-blocking" .-> AI
  AI -. "Cached commentary / summary" .-> Bus
  Sim -. "Wicket event" .-> Push
```

## Workspace Layout

- **`packages/shared`**: Single source of truth for Zod v4 request/response/WebSocket contracts (`contracts.ts`), the 3-match catalog and rosters (`teams.ts`), and the pure deterministic cricket rules engine `applyBall(state, ball)` (`engine.ts`).
- **`apps/api`**: Express 5 HTTP server, `ws` WebSocket hub (`src/ws/hub.ts`), Prisma 6 PostgreSQL repositories (`src/db/`), per-match `MatchSimulator` (`src/simulator/`), transactional predictions & leaderboard (`src/predictions/`), moderation pipeline (`src/chat/`), grounded AI commentary/Ask/summary services (`src/ai/`), Redis pub/sub & rate limiter adapter (`src/realtime/bus.ts`), persistent wicket push (`src/push/`), and admin telemetry/controls (`src/routes/admin.ts`, `src/routes/simulate.ts`).
- **`apps/web`**: Mobile-first Pitchside UI (`src/ui/krikbuzz-ui.css`, `Figtree` + `Sora`, light/dark tokens from `360px`), shared single-socket `LiveMatchProvider` (`src/lib/live-match-context.tsx`), `MatchSwitcher` (`src/components/MatchSwitcher.tsx`), virtualised ball feed (`react-virtuoso`), offline scorecard PWA (`vite-plugin-pwa`), Web Speech API voice Ask, and opt-in wicket push subscription (`public/push-sw.js`, base64url VAPID key decoding).

## Data Model (PostgreSQL via Prisma)

Migrations: `0001_init`, `0002_push_subscriptions`.

- **`User`**: unique `email`, bcrypt `passwordHash` (never returned), `name`, `role` (`FAN` | `ADMIN`).
- **`Match`**: `id` (`demo`, `delhi-chennai`, `kolkata-hyderabad`), `seed`, `status` (`live` | `innings_break` | `completed`), `cycle`, `cycleStartSeq`, `lastSeq`, `oversPerInnings`.
- **`Ball`**: unique `(matchId, seq)`, indexed `(matchId, cycle)`. `seq` never resets across cycles; `cycle` increments on restart; `over` and `innings` are 1-indexed (displayed as `(over - 1).ball`).
- **`Commentary`**: unique `(matchId, seq)`, indexed `(matchId, cycle)`, `ballHash` (SHA-256 of ball payload) for cross-cycle caching, `source` (`ai` | `template`). Template writes never overwrite existing `ai` lines.
- **`Prediction`**: unique `(userId, matchId, cycle, innings, over)`, indexed `(matchId, cycle, innings, over)`. All cycles are kept so leaderboard totals span every cycle.
- **`ChatMessage`**: indexed `(matchId, createdAt)`. Stored only after passing rate limit and moderation.
- **`Summary`**: unique `(matchId, cycle, innings)`, stores 3 code-selected highlights and phrased summary text.
- **`PushSubscription`**: unique `endpoint`, hydrated on boot and deleted automatically on `404`/`410`.

Retention: when a new cycle starts, balls, commentary, and summaries older than the last 50 cycles are pruned (`src/db/maintenance.ts`); `Prediction` rows remain untouched for cumulative leaderboards.

## Core Flows

### 1. Always-Live Multi-Match Simulator & Zero-Downtime Recovery
- Three T20 matches run concurrently with staggered startup offsets (+800 ms) so DB and LLM calls spread smoothly:
  - `demo`: Mumbai Meteors vs Bengaluru Bolts (primary evaluator match, returned first by `GET /api/matches`)
  - `delhi-chennai`: Delhi Dragons vs Chennai Cyclones
  - `kolkata-hyderabad`: Kolkata Comets vs Hyderabad Hawks
- Randomness is seeded with `seedrandom("${seed}:${innings}:${deliveryIndex}")` so cycles repeat cleanly and mid-match restarts produce the exact same match.
- All ball writes and prediction lock checks share one `PQueue({ concurrency: 1 })` per match.
- **Save before broadcasting**: every delivery commits to PostgreSQL in a transaction (`ball.create` + `match.update`) before updating memory or publishing to WebSocket clients.
- **Overlapping deploy recovery (`P2002`)**: if an old container writes `seq = N` during a zero-downtime deploy right after a new container boots from `N - 1`, hitting Prisma `P2002` triggers a single `await this.init()` resync from PostgreSQL instead of retrying stale `N` forever. The interval skips firing while `this.queue.size > 0` to prevent pile-ups during slow DB windows.

### 2. Missed-Ball Recovery (WebSocket Hub + Client)
1. **Server subscribe-and-buffer (`apps/api/src/ws/hub.ts`)**: on `/ws?matchId=<id>&since=<seq>`, the socket joins its match room in `buffering` mode *before* querying PostgreSQL. The hub loads `seq > since` ascending, sends stored balls, flushes buffered live messages while dropping any duplicate `ball.seq`, and switches to `live` mode. No `since` means live only.
2. **Backpressure & health**: pings every 30 s, terminates dead sockets or clients with `> 1 MB` buffered, caps `maxPayload` at `4096` bytes, limits total/per-IP connections and replay buffer length, and closes unknown matches with `4404`.
3. **Client resilience (`apps/web/src/hooks/useLiveMatch.ts`)**: loads from `cycleStartSeq`, passes a dynamic URL builder to `partysocket/ws` so every reconnect sends the newest `lastSeq`, drops duplicate `seq`s, refills detected sequence gaps via `GET /api/matches/:id/balls?since=<lastSeq>`, resets on a new `cycle`, and polls every 2 s after repeated socket failures.
4. **Redis restart refill (`apps/api/src/realtime/bus.ts`)**: when `REDIS_URL` is configured, `RedisRealtimeBus` tracks `lastBallSeq` per match and refills missed balls from PostgreSQL on reconnect (`ready`) or sequence gaps.

### 3. Predictions & Transactional Scoring
- Fans can predict the next over (`0-5`, `6-10`, `11+`), or over `1` of the next innings/cycle.
- Lock check (`hasBallInOver` + allowed target check) and insert run inside the match's ball queue and are backed by the unique DB index `(userId, matchId, cycle, innings, over)`.
- At over end (or innings end for a shortened over), `scoreOverTransaction` scores `pending` rows once only in a transaction (`10` exact, `3` adjacent, `0` otherwise, or `void` for shortened overs). On server boot, `recoverUnscoredOvers` settles any unscored completed/void overs.

### 4. Chat Moderation Pipeline
Order enforced in `apps/api/src/routes/chat.ts` and `src/chat/moderation.ts`:
1. Rate limit: `5` messages per `10` seconds (`429`).
2. Length validation: `1–300` characters (`400`).
3. Local normalization: NFKD diacritic folding, homoglyph map, zero-width stripping, leetspeak map, repeated-character collapse, spaced single-letter joining (without fusing normal neighboring words like `"over and in"`), `obscenity`, Hinglish blocklist, and unambiguous self-harm phrase guard (`go die`, `kill yourself`, `kys`).
4. LRU cache lookup (30 min TTL).
5. Optional Groq classifier (`maxRetries: 0`, 3 s timeout, explicitly allowing sports idioms like `"Kohli killed it!"`).
- Abuse returns `422` and is never stored or broadcast. If AI fails or times out, the local filter decides. Chat is always rendered as plain React text.

### 5. Grounded AI & Guardrails (Never Computes Stats)
- **Deterministic math**: scores, run rates, required rates, batter/bowler figures, partnerships, highlights, and leaderboard points are computed strictly in TypeScript (`packages/shared/src/engine.ts`, `apps/api/src/predictions/scoring.ts`).
- **Commentary (`src/ai/commentary.ts`)**: `getCommentaryNow` never blocks the live feed — returns cached AI commentary or varied broadcast-style template immediately, batches misses up to `12` balls (`batchFlushMs: 10s`), tries `Groq -> Gemini -> template` with `opossum` circuit breakers, 3 s timeout, and exponential `429` backoff. Output validator rejects >15 words, multi-line/JSON output, any number not in that ball's data, and any catalog player name not participating in that ball.
- **Ask the Match (`src/ai/ask.ts`)**: refuses predictions (`"Who will win?"`) and prompt injections first; matches deterministic keywords across 14 intents using the *current match's* players (prioritizing `top_scorer`/`top_wicket_taker` phrasing before generic `batter`/`bowler`); only falls back to Groq for strict Zod-validated `{ intent, player }` JSON. Fixed sentences are filled from computed match state.
- **Innings Summary (`src/ai/summary.ts`)**: code picks the 3 highlights (top score, best bowling, biggest over); AI only phrases them with a word cap and template fallback, stored once per `(matchId, cycle, innings)`.

### 6. Security & Admin Controls
- `helmet` CSP (`scriptSrc: ["'self'"]`), JSON body limit `64kb`, exact-origin CORS via `ALLOWED_ORIGINS` (switching `crossOriginResourcePolicy` to `cross-origin` when configured), `TRUST_PROXY=1` on Render, fail-closed `JWT_SECRET` (`>= 32` chars outside dev/test), Pino logs without secrets, and `401` auto-logout on the web client.
- `POST /api/matches/:id/simulate` and `GET /api/admin/overview` require `requireAuth` + `requireRole("ADMIN", resolveUserRole)` (re-checking role from PostgreSQL on every request so demoted admins lose access immediately). `/api/admin/overview` returns only booleans, model names, and aggregate counts — never secrets, emails, or password hashes.

### 7. Simulated Visuals Disclosure
- Because the ball contract contains no pitch/shot coordinates, the **Wagon wheel** and **Pitch map** SVGs derive deterministic positions from `seq` and are explicitly labeled as simulated in the UI.

## Multi-Instance Scaling & 100,000-Fan Bottlenecks

- **Two-instance mode (G1)**: set `REDIS_URL` on both API instances, `SIMULATOR_ENABLED=true` on exactly one leader, and `SIMULATOR_ENABLED=false` on replicas (which advance in-memory state via `applyExternalBall` and refill gaps from PostgreSQL). Without `REDIS_URL`, the server runs cleanly on `InMemoryRealtimeBus`.
- **What breaks first at 100,000 fans & fixes**:
  1. *Single-node WebSocket fan-out CPU/RAM/FD limits* → stateless WS edge pods behind an L4 load balancer, sharded pub/sub (Redis Cluster / NATS), and a single dedicated simulator worker.
  2. *Reconnect storms on PostgreSQL (`GET /balls?since=`)* → cache immutable cycle ball arrays in Redis/CDN, coalesce replay requests per `(matchId, since)`, add client reconnect jitter, and use PgBouncer + read replicas.
  3. *Chat write/moderation bursts at wickets* → Redis sliding-window rate limits, local filter + cache upfront, async queue for secondary AI checks, and batched/partitioned inserts.
  4. *Egress bandwidth duplication* → broadcast top-N leaderboard diffs on over boundaries only and keep aggressive backpressure drops (`> 1 MB` buffered).

## Verification

- `packages/shared`: Zod contract and cricket rules engine tests.
- `apps/api`: Auth/roles, simulator (`seed`, restart, concurrency, `P2002` deploy resync), match replay, `WsHub` 50-client fan-out, transactional predictions, moderation + false-positive checks, grounded commentary/Ask/summary, push routes, admin RBAC/telemetry, Redis bus (mocked), full contract suite, and real PostgreSQL schema migrations via `@electric-sql/pglite`.
- `apps/web`: RTL/MSW tests for every screen, state, error (`401`/`409`/`422`/`429`), offline/voice/push bonus features, Admin panel, plus Playwright + `@axe-core/playwright` (`layout.spec.ts`, `user-flow.spec.ts`, unmocked `live-flow.spec.ts`).
- Production scripts: `apps/api/scripts/verify-50-ws.mjs` (50 concurrent WSS clients + 10-client reconnect gap/duplicate check).
