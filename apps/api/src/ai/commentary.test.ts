import { TEAM_A, TEAM_B, type BallMessage, type CommentaryMessage } from "@krikbuzz/shared";
import { describe, expect, it, vi } from "vitest";
import {
  CommentaryService,
  hashBallData,
  validateCommentaryLine
} from "./commentary.js";

function makeBall(seq: number, runsBat = 4): BallMessage {
  return {
    type: "ball",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: ((seq - 1) % 6) + 1,
    isLegal: true,
    striker: TEAM_A.players[0]!,
    nonStriker: TEAM_A.players[1]!,
    bowler: TEAM_B.bowlers[0]!,
    runsBat,
    extraType: null,
    extraRuns: 0,
    wicket: null
  };
}

describe("CommentaryService", () => {
  it("batches 12 balls per call, caches by ball-data hash, and logs tokens", async () => {
    const tokenLogs: Array<{ provider: string; promptTokens?: number }> = [];
    const groq = vi.fn((balls: readonly BallMessage[]) =>
      Promise.resolve({
        lines: balls.map(
          (b) => `${b.striker} hits ${b.runsBat} off ${b.bowler}.`
        ),
        promptTokens: 120,
        completionTokens: 80
      })
    );
    const service = new CommentaryService({
      groqProvider: groq,
      onTokens: (info) => tokenLogs.push(info)
    });

    const batch = Array.from({ length: 13 }, (_, i) => makeBall(i + 1, i % 5));
    await service.pregenerateBatch(batch);

    expect(groq).toHaveBeenCalledTimes(2);
    expect(groq.mock.calls[0]![0]).toHaveLength(12);
    expect(groq.mock.calls[1]![0]).toHaveLength(1);
    expect(tokenLogs[0]).toMatchObject({ provider: "groq", promptTokens: 120 });

    // Same ball data in cycle 2 hashes identically and hits cache
    const cycle2Ball = { ...batch[0]!, cycle: 2, seq: 999 };
    expect(hashBallData(cycle2Ball)).toBe(hashBallData(batch[0]!));
    expect(service.getCommentaryNow(cycle2Ball).source).toBe("ai");
    expect(groq).toHaveBeenCalledTimes(2);
  });

  it("rejects lines exceeding 15 words, wrong numbers, or unrelated player names", () => {
    const b = makeBall(1, 4);
    expect(validateCommentaryLine("Aarav Rao cracks four off Harsh Gowda.", b)).toBe(
      true
    );
    expect(
      validateCommentaryLine(
        "Over 0.1: Aarav Rao cracks 4 off Harsh Gowda.",
        b
      )
    ).toBe(true);
    expect(
      validateCommentaryLine(
        "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen",
        b
      )
    ).toBe(false);
    expect(validateCommentaryLine("Aarav Rao hits 99 runs today.", b)).toBe(false);
    expect(validateCommentaryLine("Arjun Nair watches that boundary.", b)).toBe(
      false
    );
  });

  it("falls back from Groq timeout to Gemini, and from bad output to template", async () => {
    const slowGroq = vi.fn(
      (_balls: readonly BallMessage[], signal: AbortSignal) =>
        new Promise<{ lines: string[] }>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
    const gemini = vi.fn(() =>
      Promise.resolve({
        lines: ["Aarav Rao finds the gap for 4 off Harsh Gowda."]
      })
    );

    const service = new CommentaryService({
      groqProvider: slowGroq,
      geminiProvider: gemini,
      timeoutMs: 60
    });
    const b = makeBall(1, 4);
    await service.pregenerateBatch([b]);

    expect(slowGroq).toHaveBeenCalledTimes(1);
    expect(gemini).toHaveBeenCalledTimes(1);
    expect(service.getCommentaryNow(b).source).toBe("ai");

    const badService = new CommentaryService({
      groqProvider: () =>
        Promise.resolve({ lines: ["Arjun Nair smashes 50 runs!"] })
    });
    await badService.pregenerateBatch([b]);
    expect(badService.getCommentaryNow(b).source).toBe("template");
  });

  it("applies 429 backoff and opens circuit breaker after repeated failures", async () => {
    const rateLimited = vi.fn(() =>
      Promise.reject(Object.assign(new Error("429 Too Many Requests"), { status: 429 }))
    );
    const backoffService = new CommentaryService({
      groqProvider: rateLimited,
      baseBackoffMs: 5000
    });

    await backoffService.pregenerateBatch([makeBall(1, 1)]);
    await backoffService.pregenerateBatch([makeBall(2, 2)]);
    expect(rateLimited).toHaveBeenCalledTimes(1);

    const failing = vi.fn(() => Promise.reject(new Error("500 error")));
    const breakerService = new CommentaryService({
      groqProvider: failing,
      breakerVolumeThreshold: 2,
      breakerResetTimeoutMs: 10_000
    });
    await breakerService.pregenerateBatch([makeBall(1, 1)]);
    await breakerService.pregenerateBatch([makeBall(2, 2)]);
    await breakerService.pregenerateBatch([makeBall(3, 3)]);
    // Circuit opened after 2 failures, so 3rd ball skips calling provider
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it("never blocks ball delivery on cache miss and updates asynchronously", async () => {
    const asyncUpdates: CommentaryMessage[] = [];
    const delayedGroq = vi.fn(
      (balls: readonly BallMessage[]) =>
        new Promise<{ lines: string[] }>((resolve) => {
          setTimeout(
            () =>
              resolve({
                lines: [`${balls[0]!.striker} drives 4 off ${balls[0]!.bowler}.`]
              }),
            40
          );
        })
    );
    const service = new CommentaryService({
      groqProvider: delayedGroq,
      onAsyncCommentary: (msg) => asyncUpdates.push(msg)
    });

    const start = Date.now();
    const immediate = service.getCommentaryNow(makeBall(1, 4));
    expect(Date.now() - start).toBeLessThan(20);
    expect(immediate.source).toBe("template");

    await new Promise((r) => setTimeout(r, 80));
    expect(asyncUpdates).toHaveLength(1);
    expect(asyncUpdates[0]!.source).toBe("ai");
  });

  it("hydrates cached AI lines from repo across restart and does not call AI again", async () => {
    const dbCache = new Map<string, string>();
    const repo = {
      loadCachedByHash: () => Promise.resolve(new Map(dbCache)),
      save: (_matchId: string, msg: CommentaryMessage, hash: string) => {
        if (msg.source === "ai") dbCache.set(hash, msg.text);
        return Promise.resolve();
      }
    };

    const groq1 = vi.fn((balls: readonly BallMessage[]) =>
      Promise.resolve({
        lines: [`${balls[0]!.striker} cracks 4 off ${balls[0]!.bowler}.`]
      })
    );
    const s1 = new CommentaryService({ repo, matchId: "m1", groqProvider: groq1 });
    const ball = makeBall(1, 4);
    s1.getCommentaryNow(ball);
    await new Promise((r) => setTimeout(r, 50));
    expect(groq1).toHaveBeenCalledTimes(1);
    expect(dbCache.size).toBe(1);

    // Simulated restart: fresh instance hydrates from Postgres repo
    const groq2 = vi.fn(() =>
      Promise.resolve({ lines: ["Should never be called"] })
    );
    const s2 = new CommentaryService({ repo, matchId: "m1", groqProvider: groq2 });
    const hydrated = await s2.hydrateCache("m1");
    expect(hydrated).toBe(1);
    const afterRestart = s2.getCommentaryNow({ ...ball, seq: 99, cycle: 2 });
    expect(afterRestart.source).toBe("ai");
    expect(groq2).not.toHaveBeenCalled();
  });
});
