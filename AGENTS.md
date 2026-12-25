# Krikbuzz Live — Project Rules (Part A)

You are a senior full-stack developer. Build Krikbuzz Live: a mobile-first, real-time cricket match centre with AI. Priorities: correct data, reliable realtime, grounded AI, then polish.

## Working rules
- Do only the phase given. Read `PROGRESS.md` and only the files you need.
- Write tests with the code. Done means type check, lint and all tests pass when actually run. Never weaken or skip a test.
- Write the least code that works. Prefer a listed library. No unused code or extra features.
- Check current library docs; do not guess APIs. Show only changes, not whole unchanged files.
- TypeScript strict, zod on all input, secrets only in server `.env` (commit `.env.example`).
- If a choice is not covered here, pick the simplest and record it in `PROGRESS.md`. Ask only if it would change the contract.
- Finish with: what changed, test output, commit message, updated `PROGRESS.md`. Then stop.

## Stack
| Area | Use |
| --- | --- |
| Repo | pnpm workspaces: `apps/web`, `apps/api`, `packages/shared` |
| Web | Vite, React, React Router, Tailwind, shadcn/ui, lucide-react, sonner, react-virtuoso |
| Web logic | TanStack Query, Zustand, react-hook-form, partysocket |
| API | Express, ws (not Socket.IO), Prisma, Postgres, helmet, pino, p-queue |
| Security | bcryptjs, jsonwebtoken, rate-limiter-flexible |
| AI | groq-sdk, @google/genai, opossum, lru-cache, obscenity |
| Other | seedrandom, ioredis, vite-plugin-pwa, web-push |
| Tests | Vitest, Supertest, React Testing Library, MSW, Playwright, @axe-core/playwright |

## Contract (do not change)
| Endpoint | Notes |
| --- | --- |
| `GET /api/health` | `{status:"ok"}` |
| `POST /api/auth/signup` | `{email,password,name}` → `{token,user}` |
| `POST /api/auth/login` | `{email,password}` → `{token,user}` |
| `GET /api/matches` | includes `score`, `cycleStartSeq`, `lastSeq` |
| `GET /api/matches/:id/balls?since=<seq>` | `{balls}`, all after `seq`, in order |
| `POST /api/matches/:id/predictions` | `{innings,over,bucket}`; bucket `0-5`, `6-10`, `11+`; auth |
| `GET /api/matches/:id/predictions/me` | auth |
| `GET /api/matches/:id/leaderboard` | public |
| `GET /api/matches/:id/chat` | public history |
| `POST /api/matches/:id/chat` | `{text}`; auth |
| `POST /api/matches/:id/ask` | `{question}` → `{answer}`; auth |
| `POST /api/matches/:id/simulate` | `{outcome?}`; admin |
| `/ws?matchId=<id>&since=<seq>` | public WebSocket |

- Ball message: `{type:"ball",seq,cycle,innings,over,ball,isLegal,striker,nonStriker,bowler,runsBat,extraType,extraRuns,wicket}`.
- Other WebSocket types: `commentary`, `chat`, `leaderboard`, `summary`.
- Errors: `{error:{code,message}}`.

## Decisions
- Match demo: T20, 2 innings, two fictional teams, loops forever. One ball every 2.5 seconds; no gap over 3 seconds.
- `seq` is an integer that never resets; `cycle` rises on restart. `over` and `innings` start at 1.
- Points: 10 exact, 3 adjacent bucket, else 0. Over runs include extras. An over cut short by an innings end is void. Leaderboard totals all cycles.
- Save before broadcasting. AI never blocks the live feed and never calculates.
