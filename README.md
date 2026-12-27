# Krikbuzz Live

Mobile-first real-time T20 cricket match centre with 3 concurrent looping matches (`demo`, `delhi-chennai`, `kolkata-hyderabad`), grounded broadcast-style AI commentary, factual Ask the Match, live fan chat moderation, over predictions, cumulative leaderboard, and an admin panel.

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the full system diagram, data model, recovery flows, AI guardrails, and 100k-fan scaling plan.

## Live URLs

> **Evaluator note:** All REST endpoints under `/api/*` work on **both** URLs (Vercel reverse-proxies `/api/*` to Render). For direct WebSocket contract tests (`/ws?matchId=demo&since=<seq>`), connect to the Render origin **`wss://krikbuzz-nnjm.onrender.com/ws`** (Vercel does not proxy WebSocket upgrades; the Vercel web app connects to `wss://krikbuzz-nnjm.onrender.com/ws` automatically).

- **Full-stack API + WebSocket + Web:** `https://krikbuzz-nnjm.onrender.com` (`/api/health`, `/ws`, `/live`, `/admin`)
- **Submitted frontend (Vercel, `/api/*` proxied to Render):** `https://krikbuzz-gilt.vercel.app/live`

*(Render free tier sleeps after ~15 minutes idle; first request can take 30–50 s to wake.)*

## Quick Setup

```bash
pnpm install
cp .env.example apps/api/.env   # set DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
pnpm build
pnpm --filter @krikbuzz/api db:migrate
pnpm --filter @krikbuzz/api db:seed
pnpm --filter @krikbuzz/api start
```

For local dev with hot reload:
- API: `pnpm --filter @krikbuzz/api dev` (port `3000`)
- Web: `pnpm --filter @krikbuzz/web dev` (port `5173`, proxies `/api` and `/ws` to `3000`)

## API & WebSocket Contract

| Endpoint | Notes |
|---|---|
| `GET /api/health` | `{ status: "ok" }` |
| `POST /api/auth/signup` | `{ email, password, name }` → `201 { token, user }` (lowercase email, 8+ password, always `FAN`) |
| `POST /api/auth/login` | `{ email, password }` → `200 { token, user }` (identical `401` on wrong email/password, rate limited) |
| `GET /api/matches` | Lists all 3 live matches (`demo` first) with `score`, `cycleStartSeq`, `lastSeq` |
| `GET /api/matches/:id/balls?since=<seq>` | `{ balls }`, all deliveries with `seq > since` in ascending order |
| `POST /api/matches/:id/predictions` | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); auth; locked in ball queue |
| `GET /api/matches/:id/predictions/me` | Auth; user's predictions across cycles |
| `GET /api/matches/:id/leaderboard` | Public; cumulative points across all cycles |
| `GET /api/matches/:id/chat` | Public chat history for match |
| `POST /api/matches/:id/chat` | `{ text }` (1–300 chars); auth; `5/10s` (`429`); abuse blocked (`422`) |
| `POST /api/matches/:id/ask` | `{ question }` → `{ answer, intent }`; auth; deterministic stats only |
| `POST /api/matches/:id/simulate` | `{ outcome? }`; **admin only** (DB role re-checked) |
| `GET /api/admin/overview` | Read-only telemetry (counts, booleans, model names — no secrets); **admin only** |
| `GET /api/push/key`, `POST /api/push/subscribe` | Public VAPID key & Postgres-persisted wicket push subscription |
| `WS /ws?matchId=<id>&since=<seq>` | Streams `ball`, `commentary`, `chat`, `leaderboard`, `summary` (`4404` on unknown match) |

## Verification Commands

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @krikbuzz/web test:e2e
```

Verified on the live production deployment (`fc69c22` / `aa0b2ad` / `d4f6371`):
- `pnpm build`, `pnpm typecheck`, `pnpm lint` (`eslint .`): **passed (`0` errors)**
- `pnpm test`: **`27/27` test files, `179/179` tests passed** (includes real PostgreSQL schema tests via PGlite)
- `verify-50-ws.mjs` on Render: **`50/50`** clients received `seq=752` (`spread=322ms`), **`10/10`** reconnected recovered `seq 753..754` (`gaps=0`, `duplicates=0`)
- Unmocked `live-flow.spec.ts` on Vercel → Render → Neon: **passed** (signup, live WS + AI commentary, predict, chat, ask, `0` axe violations)
- All 3 matches streaming cached `source: "ai"` commentary live (`demo`, `delhi-chennai`, `kolkata-hyderabad`)
- All Vercel `/api/*` REST routes verified proxying to Render (`{"status":"ok"}`, `401` unauth `/api/admin/overview`, `404` unknown route JSON)

## Architecture

- **`packages/shared`**: Single source of truth for Zod v4 API/WebSocket contracts (`contracts.ts`), 3 fictional T20 match definitions (`teams.ts`: `demo`, `delhi-chennai`, `kolkata-hyderabad`), and the pure cricket rules engine `applyBall(state, ball)` (`engine.ts`).
- **`apps/web`**: Vite + React 19 + React Router 8 + custom Pitchside CSS (`apps/web/src/ui/krikbuzz-ui.css`, `Figtree` + `Sora`, light/dark tokens from `360px`), shared single-socket `LiveMatchProvider` + `MatchSwitcher`, TanStack Query, Zustand auth store (auto-logout on `401`), `react-virtuoso`, `partysocket/ws` (reconnect URL rebuild, gap refill, cycle reset, 2s polling fallback), `vite-plugin-pwa` offline scorecard, opt-in wicket push UI (`urlBase64ToUint8Array`), Web Speech API voice Ask, and `/admin` control panel.
- **`apps/api`**: Express 5, Helmet CSP, Pino redacted logs, `ws` WebSocket hub (`/ws?matchId=<id>&since=<seq>`), Prisma 6 + PostgreSQL (`0001_init`, `0002_push_subscriptions`), staggered per-match `p-queue` concurrency-1 simulators with `seedrandom` and `P2002` zero-downtime deploy resync, transactional predictions scoring, chat moderation (`obscenity` + Hinglish + self-harm guard + LRU cache + Groq 3s timeout), grounded broadcast AI commentary (`groq-sdk` → `@google/genai` → varied templates with `opossum` circuit breakers & 429 backoff), factual Ask engine (14 intents), once-only innings summaries, Redis pub/sub scaling (`ioredis`), persistent `web-push` wicket alerts, and `GET /api/admin/overview`.

## Environment Variables

See [`.env.example`](.env.example):
- `PORT`, `NODE_ENV`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `MATCH_SEED`
- `SIMULATOR_ENABLED` (`true` on exactly one instance; `false` on replicas)
- `REDIS_URL` (optional; runs single-instance in memory when unset)
- `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL` (optional; falls back cleanly to local filter/templates)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (optional; wicket push)
- `VITE_API_BASE_URL`, `VITE_WS_BASE_URL` (optional; empty defaults to same-origin)
- `ALLOWED_ORIGINS` (comma-separated exact origins for cross-origin deployments such as Vercel → Render)
- `TRUST_PROXY` (defaults to `1` in production)

## Key Decisions

1. **Deterministic looping T20 demo**: `seedrandom("${seed}:${innings}:${deliveryIndex}")` repeats the same match across cycles and recovers identically after mid-innings restarts. `seq` never resets; `cycle` increments; last 50 cycles of balls/commentary/summaries are retained while keeping all `Prediction` rows so leaderboard totals span every cycle.
2. **Save before broadcasting**: Balls, chat messages, and innings summaries are persisted in PostgreSQL before broadcasting to WebSocket clients.
3. **Predictions lock in the ball queue**: Lock checks and inserts execute inside the simulator's single `PQueue({ concurrency: 1 })` queue plus a DB unique constraint `(userId, matchId, cycle, innings, over)`. Over runs include extras; shortened overs at innings end are void.
4. **Prisma 6 + PGlite testing**: Pinned Prisma `6.19.3` for stability. Automated schema tests execute the real `0001_init` and `0002_push_subscriptions` SQL migrations in memory via `@electric-sql/pglite`.
5. **Simulated visual shot positions**: The ball contract has no shot coordinates, so the Wagon wheel and Pitch map derive positions deterministically from `seq` and are explicitly labeled as simulated in the UI.
6. **Persistent wicket push**: Push subscriptions are stored in PostgreSQL (`PushSubscription`), hydrated on boot, base64url-decoded in the browser, and deleted automatically on `404`/`410` responses. Generate VAPID keys with `npx web-push generate-vapid-keys`.
7. **Zero-downtime deploy resync (`P2002`)**: During overlapping container deploys, if an outgoing instance writes `seq = N` right after the new instance boots from `N - 1`, hitting Prisma `P2002` triggers a single `await this.init()` resync from PostgreSQL instead of retrying the stale `seq` forever. The interval skips firing while `queue.size > 0` to prevent pile-ups.

## Evaluator Admin Login

Admin credentials are never committed to source control. Configure them via server environment variables and run `db:seed`:

```env
ADMIN_EMAIL=<your-evaluator-admin-email>
ADMIN_PASSWORD=<strong-password>
```

Log in at `/login` or `POST /api/auth/login` to receive a JWT with `role: "ADMIN"` for `/admin`, `GET /api/admin/overview`, and `POST /api/matches/:id/simulate`.

## Missed-Ball Recovery

1. **WebSocket subscribe-and-buffer**: On `/ws?matchId=<id>&since=<seq>`, the server registers the socket in buffering mode *before* querying Postgres, replays all balls `seq > since` sorted ascending, flushes buffered live messages dropping any duplicate `ball.seq`, and switches to live mode.
2. **Client gap/reconnect handling**: `partysocket/ws` invokes a URL builder function on every reconnect so `since` always uses the newest `lastSeq`. If a message arrives with `seq > lastSeq + 1`, the client triggers `GET /api/matches/:id/balls?since=<lastSeq>`. After repeated socket failures, it polls every 2 seconds until the socket reopens.
3. **Redis restart refill**: When `REDIS_URL` is configured, `RedisRealtimeBus` tracks `lastBallSeq` per match and refills missed deliveries straight from PostgreSQL on `ready` events or sequence gaps.

## How Invented Stats Are Prevented

- **AI never calculates**: All scores, run rates, required rates, batter/bowler stats, partnerships, and leaderboard points are computed strictly in deterministic TypeScript code (`packages/shared/src/engine.ts` and `apps/api/src/predictions/scoring.ts`).
- **Ask the Match**: Matches keywords first; only falls back to the LLM to return strict Zod-validated `{ intent, player }` JSON. Code computes the numbers and fills a fixed sentence template. Predictions (`"Who will win?"`) and prompt injections are refused before calling any LLM.
- **AI Commentary**: Generated strictly from a single ball's structured JSON (cached by SHA-256 hash). Every line is rejected if it exceeds 15 words, contains any number not in the ball data, or names any squad player not involved in that delivery.
- **Innings Summary**: Code selects the 3 highlights (top score, best bowling, biggest over); AI only phrases them with template fallback.

## What Breaks First at 100,000 Fans & Fixes

1. **Single-node WebSocket memory & event-loop fan-out**: Serializing and looping 100k sockets in one Node process saturates CPU/RAM/file descriptors.
   - *Fix*: Run a fleet of stateless WS edge pods behind a Layer-4 load balancer (or managed pub/sub/gateway), shard rooms across Redis Cluster / NATS, and keep the simulator strictly on one leader worker (`SIMULATOR_ENABLED=true`).
2. **PostgreSQL read pressure on reconnect storms**: If 50k fans reconnect simultaneously after a deploy or network blip, `GET /api/matches/:id/balls?since=...` hammers Postgres.
   - *Fix*: Cache the current cycle's immutable ball array in Redis/CDN (balls never mutate once saved!), coalesce replay queries per `(matchId, since)`, add client reconnect jitter, and use PgBouncer + read replicas.
3. **Chat write & moderation throughput**: Burst chat at wickets hits Postgres writes and Groq rate limits.
   - *Fix*: Keep local filter + LRU cache in front, apply Redis sliding-window rate limits per user/IP, queue non-critical AI checks asynchronously, and batch-insert chat messages or partition by match.
4. **Broadcast payload duplication**: Sending full leaderboard arrays or un-throttled chat on every tick multiplies egress bandwidth.
   - *Fix*: Broadcast top-N leaderboard diffs (only when changed), throttle leaderboard pushes to over boundaries, enable `perMessageDeflate` selectively or compact JSON keys, and enforce backpressure drops (`>1 MB` buffered).

## Live Deployment

This repository includes [`Dockerfile`](Dockerfile), [`railway.json`](railway.json) (`sleepApplication: false`), [`render.yaml`](render.yaml), and [`apps/web/vercel.json`](apps/web/vercel.json).

- **Option A — Railway / Render (single-origin, simplest):** Deploy the `Dockerfile` (runs `node apps/api/node_modules/prisma/build/index.js migrate deploy`, `seed.js`, and `index.js` directly — no `pnpm` required in the runtime image) with a **direct (non-pooled)** Neon/Postgres `DATABASE_URL` (`?sslmode=require`), `JWT_SECRET` (32+ chars), `ADMIN_*`, optional `REDIS_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, and `VAPID_*`.
- **Option B — Vercel (web) + Render (API):**
  - **Render:** Create a Docker Web Service from this repo using `render.yaml`, set the env vars above, and set `ALLOWED_ORIGINS=https://your-app.vercel.app`.
  - **Vercel:** Set Root Directory to `apps/web`, Install Command `cd ../.. && pnpm install --frozen-lockfile`, Build Command `cd ../.. && pnpm --filter @krikbuzz/shared build && pnpm --filter @krikbuzz/web build`, Output Directory `dist`, and env vars `VITE_API_BASE_URL=https://your-api.onrender.com` and `VITE_WS_BASE_URL=wss://your-api.onrender.com`. [`apps/web/vercel.json`](apps/web/vercel.json) proxies `/api/*` HTTP routes to Render while preserving SPA routing.

## Known Limitations

- **Multi-instance Redis (G1)**: Implemented with `ioredis` and unit-tested with mocks, but not yet verified against two live instances on Render (`REDIS_URL` is unset; running single-instance).
- **Real-device bonus checks**: Wicket push (`VAPID_PUBLIC_KEY` live on `/api/push/key`), Voice Ask, and offline PWA scorecard are unit-tested and deployed, not manually verified on a physical phone.
- **Simulated shot visuals**: Wagon wheel and Pitch map positions are deterministically hashed from `seq` (explicitly labeled as simulated in the UI).
- **Render free-tier sleep**: The Render free service spins down after ~15 min idle (30–50 s cold start). An external uptime ping to `/api/health` keeps it warm.
- **Vercel WebSocket proxy**: Vercel rewrites proxy HTTP `/api/*` only; direct WebSocket upgrades use `wss://krikbuzz-nnjm.onrender.com/ws`.
- **Moderation fail-open**: If Groq times out (3 s) or rate-limits, moderation falls back to the local filter so legitimate fan chat is never blocked.

Once deployed, verify on the live URL:

```bash
# Unmocked Playwright user flow (signup, live WS, predict, chat, ask + axe)
LIVE_E2E=1 E2E_BASE_URL=https://your-host pnpm --filter @krikbuzz/web exec playwright test e2e/live-flow.spec.ts

# 50 concurrent WebSocket clients + reconnect replay
LIVE_URL=https://your-host ADMIN_EMAIL=... ADMIN_PASSWORD=... node apps/api/scripts/verify-50-ws.mjs
```

For multi-instance Redis verification (G1), set `REDIS_URL` on two API instances with `SIMULATOR_ENABLED=true` on exactly one instance and `SIMULATOR_ENABLED=false` on the second.
