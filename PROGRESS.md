# Krikbuzz Live — Progress

## Completed Phases
- [x] **Phase 1: Setup and contracts** — pnpm workspace (`apps/web`, `apps/api`, `packages/shared`), strict TS (`5.9.3`), ESLint 10 flat config (`typescript-eslint` 8 type-checked), Vitest 5, GitHub Actions CI, `.env.example`, `AGENTS.md`, and complete Zod v4 contract schemas + tests in `packages/shared`.

## Upcoming Phases
- [ ] Phase 2: Design system and layout
- [ ] Phase 3: Auth and live UI
- [ ] Phase 4: Remaining UI
- [ ] Phase 5: Cricket rules engine
- [ ] Phase 6: Client logic
- [ ] Phase 7: Database
- [ ] Phase 8: API base and first deploy
- [ ] Phase 9: Auth and roles
- [ ] Phase 10: Simulator
- [ ] Phase 11: Match endpoints
- [ ] Phase 12: WebSocket hub
- [ ] Phase 13: Predictions and leaderboard
- [ ] Phase 14: Chat and moderation
- [ ] Phase 15: AI commentary
- [ ] Phase 16: Ask the match
- [ ] Phase 17: Innings summary
- [ ] Phase 18: Redis scaling
- [ ] Phase 19: Bonus
- [ ] Phase 20: QA and delivery

## Decisions Log
- **Project directory**: Created at `d:\krikbuzz-live` so the repo does not mix with unrelated folders in `d:\`.
- **TypeScript version**: Pinned `typescript@^5.9.3` (not 7.x) for `typescript-eslint` (`>=4.8.4 <6.1.0`) compatibility.
- **Zod version**: Used `zod@^4.6.7` (supported by `@hookform/resolvers` `^3.25.0 || ^4.0.0`) with `z.email()` and `z.iso.datetime()`.
- **Ball `ball` field**: Represents completed legal ball count in the current over after the delivery (`1..6` for legal balls; `0..5` for a wide/no-ball bowled before the next legal ball), paired with `isLegal`.
- **`BallsQuerySchema` / `WsQuerySchema`**: Strict non-negative integer parsing (`/^\d+$/` or integer number); missing/empty `since` maps to `0` for HTTP replay and `undefined` (live only) for WebSocket.
- **Signup validation**: Emails trimmed and lowercased; unknown properties (such as `role`) are stripped by Zod.
- **Local Postgres**: PostgreSQL 18 service (`postgresql-x64-18`) is installed and running locally for Phase 7+.
