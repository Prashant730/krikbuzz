import { describe, expect, it } from "vitest";
import type { BallMessage } from "./contracts.js";
import {
  applyBall,
  calculateRunRate,
  createInitialMatchState,
  getEligibleBowlers,
  startSecondInnings,
  toScoreSummary
} from "./engine.js";
import { TEAM_A, TEAM_B } from "./teams.js";

function init(oversPerInnings = 20) {
  return createInitialMatchState({
    teamA: TEAM_A,
    teamB: TEAM_B,
    cycle: 1,
    oversPerInnings
  });
}

function makeBall(
  overrides: Partial<BallMessage> & { seq?: number } = {}
): BallMessage {
  return {
    type: "ball",
    seq: overrides.seq ?? 1,
    cycle: overrides.cycle ?? 1,
    innings: overrides.innings ?? 1,
    over: overrides.over ?? 1,
    ball: overrides.ball ?? 1,
    isLegal: overrides.isLegal ?? true,
    striker: overrides.striker ?? TEAM_A.players[0]!,
    nonStriker: overrides.nonStriker ?? TEAM_A.players[1]!,
    bowler: overrides.bowler ?? TEAM_B.bowlers[0]!,
    runsBat: overrides.runsBat ?? 0,
    extraType: overrides.extraType ?? null,
    extraRuns: overrides.extraRuns ?? 0,
    wicket: overrides.wicket ?? null
  };
}

describe("cricket rules engine", () => {
  it("returns run rate 0 when no legal balls have been bowled", () => {
    const s = init();
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(5, 0)).toBe(0);
    expect(toScoreSummary(s).runRate).toBe(0);
  });

  it("handles wide: adds runs, not a legal ball, not batter runs or ball faced", () => {
    const s0 = init();
    const s1 = applyBall(
      s0,
      makeBall({
        ball: 0,
        isLegal: false,
        extraType: "wide",
        extraRuns: 1
      })
    );
    expect(s1.runs).toBe(1);
    expect(s1.legalBalls).toBe(0);
    expect(s1.ballInOver).toBe(0);
    expect(s1.batters[s0.striker]!.runs).toBe(0);
    expect(s1.batters[s0.striker]!.ballsFaced).toBe(0);
    expect(s1.bowlers[s0.bowler]!.wides).toBe(1);
    expect(s1.bowlers[s0.bowler]!.runsConceded).toBe(1);
    expect(s1.bowlers[s0.bowler]!.legalBalls).toBe(0);
    // Original state unchanged (pure)
    expect(s0.runs).toBe(0);
  });

  it("handles no-ball: adds runs, not a legal ball, sets free hit", () => {
    const s0 = init();
    const s1 = applyBall(
      s0,
      makeBall({
        ball: 0,
        isLegal: false,
        runsBat: 4,
        extraType: "noball",
        extraRuns: 1
      })
    );
    expect(s1.runs).toBe(5);
    expect(s1.legalBalls).toBe(0);
    expect(s1.isFreeHit).toBe(true);
    expect(s1.batters[s0.striker]!.runs).toBe(4);
    expect(s1.batters[s0.striker]!.fours).toBe(1);
    expect(s1.bowlers[s0.bowler]!.noBalls).toBe(1);
    expect(s1.bowlers[s0.bowler]!.runsConceded).toBe(5);
  });

  it("handles bye and leg bye: legal ball, not batter or bowler runs", () => {
    const s0 = init();
    const s1 = applyBall(
      s0,
      makeBall({ ball: 1, extraType: "bye", extraRuns: 2 })
    );
    expect(s1.runs).toBe(2);
    expect(s1.legalBalls).toBe(1);
    expect(s1.batters[s0.striker]!.runs).toBe(0);
    expect(s1.batters[s0.striker]!.ballsFaced).toBe(1);
    expect(s1.bowlers[s0.bowler]!.runsConceded).toBe(0);
    expect(s1.extras.bye).toBe(2);

    const s2 = applyBall(
      s1,
      makeBall({
        seq: 2,
        ball: 2,
        striker: s1.striker,
        nonStriker: s1.nonStriker,
        extraType: "legbye",
        extraRuns: 1
      })
    );
    expect(s2.runs).toBe(3);
    expect(s2.extras.legbye).toBe(1);
    expect(s2.batters[s0.striker]!.runs).toBe(0);
    expect(s2.bowlers[s0.bowler]!.runsConceded).toBe(0);
    // odd leg bye swaps strike
    expect(s2.striker).toBe(s0.nonStriker);
  });

  it("changes strike on odd runs and again at over end", () => {
    let s = init();
    const opener1 = s.striker;
    const opener2 = s.nonStriker;

    // Ball 1: single -> swaps
    s = applyBall(s, makeBall({ seq: 1, ball: 1, runsBat: 1 }));
    expect(s.striker).toBe(opener2);
    expect(s.nonStriker).toBe(opener1);

    // Balls 2-5: dots
    for (let b = 2; b <= 5; b += 1) {
      s = applyBall(
        s,
        makeBall({
          seq: b,
          ball: b,
          striker: s.striker,
          nonStriker: s.nonStriker
        })
      );
    }
    expect(s.striker).toBe(opener2);

    // Ball 6: odd run (1) swaps to opener1, then over end swaps back to opener2
    s = applyBall(
      s,
      makeBall({
        seq: 6,
        ball: 6,
        runsBat: 1,
        striker: s.striker,
        nonStriker: s.nonStriker
      })
    );
    expect(s.over).toBe(2);
    expect(s.ballInOver).toBe(0);
    expect(s.striker).toBe(opener2);
    expect(s.previousBowler).toBe(TEAM_B.bowlers[0]);
  });

  it("enforces free hit allows only run out and clears after legal ball", () => {
    const s0 = init();
    const fh = applyBall(
      s0,
      makeBall({
        seq: 1,
        ball: 0,
        isLegal: false,
        extraType: "noball",
        extraRuns: 1
      })
    );
    expect(fh.isFreeHit).toBe(true);

    expect(() =>
      applyBall(
        fh,
        makeBall({
          seq: 2,
          ball: 1,
          wicket: { kind: "caught", playerOut: fh.striker, fielder: "Harsh" }
        })
      )
    ).toThrow(/free hit/i);

    const afterRunOut = applyBall(
      fh,
      makeBall({
        seq: 2,
        ball: 1,
        runsBat: 1,
        wicket: {
          kind: "run_out",
          playerOut: fh.nonStriker,
          runsCompleted: 1
        }
      })
    );
    expect(afterRunOut.wickets).toBe(1);
    expect(afterRunOut.isFreeHit).toBe(false);
    expect(afterRunOut.bowlers[fh.bowler]!.wickets).toBe(0);
  });

  it("keeps completed runs on run out for either batter with no bowler wicket", () => {
    const s0 = init();
    const outNonStriker = applyBall(
      s0,
      makeBall({
        runsBat: 1,
        wicket: {
          kind: "run_out",
          playerOut: s0.nonStriker,
          runsCompleted: 1
        }
      })
    );
    expect(outNonStriker.runs).toBe(1);
    expect(outNonStriker.batters[s0.nonStriker]!.isOut).toBe(true);
    expect(outNonStriker.bowlers[s0.bowler]!.wickets).toBe(0);
    expect(outNonStriker.wickets).toBe(1);
    expect([outNonStriker.striker, outNonStriker.nonStriker]).toContain(
      TEAM_A.players[2]
    );
  });

  it.each(["caught", "bowled", "lbw", "stumped"] as const)(
    "credits bowler wicket on %s dismissal",
    (kind) => {
      const s0 = init();
      const s1 = applyBall(
        s0,
        makeBall({
          wicket: { kind, playerOut: s0.striker }
        })
      );
      expect(s1.wickets).toBe(1);
      expect(s1.batters[s0.striker]!.dismissal).toBe(kind);
      expect(s1.bowlers[s0.bowler]!.wickets).toBe(1);
    }
  );

  it("forbids consecutive overs and enforces max 4 overs per bowler", () => {
    let s = init();
    const b1 = TEAM_B.bowlers[0]!;
    const b2 = TEAM_B.bowlers[1]!;
    let seq = 1;

    // Bowl 1 over with b1
    for (let i = 1; i <= 6; i += 1) {
      s = applyBall(
        s,
        makeBall({ seq: seq++, over: 1, ball: i, bowler: b1, striker: s.striker, nonStriker: s.nonStriker })
      );
    }
    expect(() =>
      applyBall(s, makeBall({ seq: seq++, over: 2, ball: 1, bowler: b1, striker: s.striker, nonStriker: s.nonStriker }))
    ).toThrow(/consecutive/i);

    // Alternate b2 and b1 until b1 bowls 4 overs total (8 overs elapsed)
    for (let over = 2; over <= 8; over += 1) {
      const bowler = over % 2 === 0 ? b2 : b1;
      for (let ball = 1; ball <= 6; ball += 1) {
        s = applyBall(
          s,
          makeBall({ seq: seq++, over, ball, bowler, striker: s.striker, nonStriker: s.nonStriker })
        );
      }
    }
    expect(s.bowlers[b1]!.legalBalls).toBe(24);
    expect(getEligibleBowlers(s)).not.toContain(b1);
    expect(() =>
      applyBall(s, makeBall({ seq: seq++, over: 9, ball: 1, bowler: b1, striker: s.striker, nonStriker: s.nonStriker }))
    ).toThrow(/max 4 overs/i);
  });

  it("ends innings 1 on all out (10 wickets)", () => {
    let s = init();
    for (let i = 1; i <= 10; i += 1) {
      const over = Math.floor((i - 1) / 6) + 1;
      const ball = ((i - 1) % 6) + 1;
      const bowler = TEAM_B.bowlers[(over - 1) % 2]!;
      s = applyBall(
        s,
        makeBall({
          seq: i,
          over,
          ball,
          bowler,
          striker: s.striker,
          nonStriker: s.nonStriker,
          wicket: { kind: "bowled", playerOut: s.striker }
        })
      );
    }
    expect(s.status).toBe("innings_break");
    expect(s.wickets).toBe(10);
    expect(s.target).toBe(1);
  });

  it("ends innings 1 at 20 overs, supports target reached and tie in innings 2", () => {
    // 20 overs of dots -> innings break with target 1
    let s = init(20);
    let seq = 1;
    for (let over = 1; over <= 20; over += 1) {
      const bowler = TEAM_B.bowlers[(over - 1) % 5]!;
      for (let ball = 1; ball <= 6; ball += 1) {
        s = applyBall(
          s,
          makeBall({
            seq: seq++,
            over,
            ball,
            bowler,
            striker: s.striker,
            nonStriker: s.nonStriker
          })
        );
      }
    }
    expect(s.status).toBe("innings_break");
    expect(s.legalBalls).toBe(120);
    expect(s.target).toBe(1);

    // Chase won by hitting 1 run
    const s2 = startSecondInnings(s);
    const won = applyBall(
      s2,
      makeBall({
        seq: seq++,
        innings: 2,
        over: 1,
        ball: 1,
        bowler: TEAM_A.bowlers[0]!,
        striker: s2.striker,
        nonStriker: s2.nonStriker,
        runsBat: 1
      })
    );
    expect(won.status).toBe("completed");
    expect(won.result).toBe("Bengaluru Bolts won by 10 wickets");

    // Tie: innings 2 also scores 0 runs in 20 overs
    let tied = startSecondInnings(s);
    for (let over = 1; over <= 20; over += 1) {
      const bowler = TEAM_A.bowlers[(over - 1) % 5]!;
      for (let ball = 1; ball <= 6; ball += 1) {
        tied = applyBall(
          tied,
          makeBall({
            seq: seq++,
            innings: 2,
            over,
            ball,
            bowler,
            striker: tied.striker,
            nonStriker: tied.nonStriker
          })
        );
      }
    }
    expect(tied.status).toBe("completed");
    expect(tied.result).toBe("Match tied");
  });

  it("rejects balls whose over number does not match current state over", () => {
    const s = init();
    expect(() => applyBall(s, makeBall({ over: 2, ball: 1 }))).toThrow(/over/i);
  });
});
