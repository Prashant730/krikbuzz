import {
  applyBall,
  createInitialMatchState,
  startSecondInnings,
  TEAM_A,
  TEAM_B,
  type SummaryWsMessage
} from "@krikbuzz/shared";
import { describe, expect, it, vi } from "vitest";
import { SummaryService, type SummaryRepo } from "./summary.js";

function makeMemorySummaryRepo() {
  const store = new Map<string, SummaryWsMessage>();
  let saveCalls = 0;
  const repo: SummaryRepo = {
    find: (matchId, cycle, innings) =>
      Promise.resolve(store.get(`${matchId}:${cycle}:${innings}`) ?? null),
    findByContent: (matchId, innings, highlights) => {
      const target = JSON.stringify(highlights);
      for (const s of store.values()) {
        if (
          s.matchId === matchId &&
          s.innings === innings &&
          JSON.stringify(s.highlights) === target
        ) {
          return Promise.resolve({ text: s.text, source: s.source });
        }
      }
      return Promise.resolve(null);
    },
    save: (summary) => {
      saveCalls += 1;
      const key = `${summary.matchId}:${summary.cycle}:${summary.innings}`;
      if (store.has(key)) {
        return Promise.reject(Object.assign(new Error("dup"), { code: "P2002" }));
      }
      store.set(key, summary);
      return Promise.resolve(summary);
    }
  };
  return { repo, store, getSaveCalls: () => saveCalls };
}

function makeAllOutInnings1() {
  let s = createInitialMatchState({ teamA: TEAM_A, teamB: TEAM_B });
  for (let i = 1; i <= 10; i += 1) {
    const over = Math.floor((i - 1) / 6) + 1;
    const ball = ((i - 1) % 6) + 1;
    const bowler = TEAM_B.bowlers[(over - 1) % 2]!;
    s = applyBall(s, {
      type: "ball",
      seq: i,
      cycle: 1,
      innings: 1,
      over,
      ball,
      isLegal: true,
      striker: s.striker,
      nonStriker: s.nonStriker,
      bowler,
      runsBat: i === 1 ? 6 : 0,
      extraType: null,
      extraRuns: 0,
      wicket: i === 1 ? null : { kind: "bowled", playerOut: s.striker }
    });
    if (i === 10) {
      // One more wicket to finish all out (10 wickets)
      s = applyBall(s, {
        type: "ball",
        seq: i + 1,
        cycle: 1,
        innings: 1,
        over: 2,
        ball: 5,
        isLegal: true,
        striker: s.striker,
        nonStriker: s.nonStriker,
        bowler: TEAM_B.bowlers[1]!,
        runsBat: 0,
        extraType: null,
        extraRuns: 0,
        wicket: { kind: "bowled", playerOut: s.striker }
      });
    }
  }
  return s;
}

describe("SummaryService", () => {
  it("generates 3 highlights for all-out innings 1 and chase-won innings 2", async () => {
    const mem = makeMemorySummaryRepo();
    const emitted: SummaryWsMessage[] = [];
    const phraser = vi.fn((hl: readonly [string, string, string], headline: string) =>
      Promise.resolve(`${headline}! Highlights: ${hl.join(", ")}.`)
    );
    const service = new SummaryService({
      repo: mem.repo,
      aiPhraser: phraser,
      onSummary: (s) => emitted.push(s)
    });

    const inn1 = makeAllOutInnings1();
    expect(inn1.status).toBe("innings_break");
    const s1 = await service.generateOnce("m1", inn1, 1);
    expect(s1.source).toBe("ai");
    expect(s1.highlights).toHaveLength(3);
    expect(s1.highlights[0]).toMatch(/Top score: Aarav Rao 6/);
    expect(s1.highlights[1]).toMatch(/Best bowling:/);
    expect(s1.highlights[2]).toMatch(/Biggest over:/);

    // Chase won in innings 2
    let inn2 = startSecondInnings(inn1);
    inn2 = applyBall(inn2, {
      type: "ball",
      seq: 20,
      cycle: 1,
      innings: 2,
      over: 1,
      ball: 1,
      isLegal: true,
      striker: inn2.striker,
      nonStriker: inn2.nonStriker,
      bowler: TEAM_A.bowlers[0]!,
      runsBat: 6,
      extraType: null,
      extraRuns: 0,
      wicket: null
    });
    inn2 = applyBall(inn2, {
      type: "ball",
      seq: 21,
      cycle: 1,
      innings: 2,
      over: 1,
      ball: 2,
      isLegal: true,
      striker: inn2.striker,
      nonStriker: inn2.nonStriker,
      bowler: TEAM_A.bowlers[0]!,
      runsBat: 1,
      extraType: null,
      extraRuns: 0,
      wicket: null
    });
    expect(inn2.status).toBe("completed");
    const s2 = await service.generateOnce("m1", inn2, 2);
    expect(s2.text).toMatch(/won by 10 wickets/i);
    expect(emitted).toHaveLength(2);
  });

  it("falls back to template when AI is down", async () => {
    const mem = makeMemorySummaryRepo();
    const service = new SummaryService({
      repo: mem.repo,
      aiPhraser: () => Promise.reject(new Error("AI offline"))
    });
    const inn1 = makeAllOutInnings1();
    const res = await service.generateOnce("m1", inn1, 1);
    expect(res.source).toBe("template");
    expect(res.highlights).toHaveLength(3);
    expect(res.text).toContain("Top score:");
  });

  it("generates once only with no duplicate on concurrent or repeat calls", async () => {
    const mem = makeMemorySummaryRepo();
    const phraser = vi.fn(() => Promise.resolve("Great innings summary."));
    const service = new SummaryService({
      repo: mem.repo,
      aiPhraser: phraser
    });
    const inn1 = makeAllOutInnings1();

    const [a, b] = await Promise.all([
      service.generateOnce("m1", inn1, 1),
      service.generateOnce("m1", inn1, 1)
    ]);
    const c = await service.generateOnce("m1", inn1, 1);

    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(phraser).toHaveBeenCalledTimes(1);
    expect(mem.getSaveCalls()).toBe(1);
  });

  it("reuses cached summary text by content across cycles without calling AI again", async () => {
    const mem = makeMemorySummaryRepo();
    const phraser = vi.fn(() =>
      Promise.resolve("Cached AI phrasing for repeated innings.")
    );
    const service = new SummaryService({ repo: mem.repo, aiPhraser: phraser });

    const cycle1 = makeAllOutInnings1();
    const s1 = await service.generateOnce("m1", cycle1, 1);
    expect(s1.source).toBe("ai");
    expect(phraser).toHaveBeenCalledTimes(1);

    const cycle2 = { ...cycle1, cycle: 2 };
    const s2 = await service.generateOnce("m1", cycle2, 1);
    expect(s2.cycle).toBe(2);
    expect(s2.source).toBe("ai");
    expect(s2.text).toBe(s1.text);
    // AI MUST NOT be called again for identical innings highlights in cycle 2
    expect(phraser).toHaveBeenCalledTimes(1);
    expect(mem.getSaveCalls()).toBe(2);
  });

  it("does not reuse a stale template summary when AI recovers in a later cycle", async () => {
    const mem = makeMemorySummaryRepo();
    const downService = new SummaryService({
      repo: mem.repo,
      aiPhraser: () => Promise.reject(new Error("temporarily down"))
    });
    const inn1 = makeAllOutInnings1();
    const s1 = await downService.generateOnce("m1", inn1, 1);
    expect(s1.source).toBe("template");

    const phraser = vi.fn(() => Promise.resolve("Fresh AI summary after recovery."));
    const recoveredService = new SummaryService({
      repo: mem.repo,
      aiPhraser: phraser
    });
    const s2 = await recoveredService.generateOnce("m1", { ...inn1, cycle: 2 }, 1);
    expect(phraser).toHaveBeenCalledTimes(1);
    expect(s2.source).toBe("ai");
  });
});
