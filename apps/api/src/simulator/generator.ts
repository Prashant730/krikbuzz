import {
  getEligibleBowlers,
  type BallMessage,
  type ExtraType,
  type MatchState,
  type SimulateOutcome,
  type Wicket,
  type WicketKind
} from "@krikbuzz/shared";
import seedrandom from "seedrandom";

function pickOutcome(rng: () => number): SimulateOutcome {
  const roll = rng() * 100;
  // Weights: dot 32, single 32, two/three 9, four 10, six 5, wide/noball 5, bye/legbye 3, wicket 4
  if (roll < 32) return "dot";
  if (roll < 64) return "single";
  if (roll < 73) return rng() < 0.75 ? "two" : "three";
  if (roll < 83) return "four";
  if (roll < 88) return "six";
  if (roll < 93) return rng() < 0.65 ? "wide" : "noball";
  if (roll < 96) return rng() < 0.5 ? "bye" : "legbye";
  return pickWicketKind(rng);
}

function pickWicketKind(rng: () => number): WicketKind {
  // Wicket weights: caught 60, bowled 20, lbw 12, run_out 6, stumped 2
  const roll = rng() * 100;
  if (roll < 60) return "caught";
  if (roll < 80) return "bowled";
  if (roll < 92) return "lbw";
  if (roll < 98) return "run_out";
  return "stumped";
}

function chooseBowler(state: MatchState, rng: () => number): string {
  if (state.ballInOver > 0) return state.bowler;
  const eligible = getEligibleBowlers(state);
  if (eligible.length === 0) {
    // Fallback strictly for edge cases in unusually short rosters
    return state.bowlingTeam.bowlers.find((b) => b !== state.previousBowler) ?? state.bowlingTeam.bowlers[0]!;
  }
  const idx = Math.floor(rng() * eligible.length);
  return eligible[idx]!;
}

export function generateNextBall(options: {
  seed: string;
  state: MatchState;
  deliveryIndex: number;
  forcedOutcome?: SimulateOutcome;
}): BallMessage {
  const { seed, state, deliveryIndex, forcedOutcome } = options;
  const rng = seedrandom(`${seed}:${state.innings}:${deliveryIndex}`);

  const bowler = chooseBowler(state, rng);
  let outcome = forcedOutcome ?? pickOutcome(rng);

  const isWicketOutcome =
    outcome === "caught" ||
    outcome === "bowled" ||
    outcome === "lbw" ||
    outcome === "run_out" ||
    outcome === "stumped";

  // Enforce free-hit rule: only run_out is valid on a free hit.
  if (state.isFreeHit && isWicketOutcome && outcome !== "run_out") {
    if (forcedOutcome) {
      throw new Error(`Outcome "${forcedOutcome}" is not allowed on a free hit`);
    }
    outcome = "dot";
  }

  let isLegal = true;
  let runsBat = 0;
  let extraType: ExtraType | null = null;
  let extraRuns = 0;
  let wicket: Wicket | null = null;

  switch (outcome) {
    case "dot":
      break;
    case "single":
      runsBat = 1;
      break;
    case "two":
      runsBat = 2;
      break;
    case "three":
      runsBat = 3;
      break;
    case "four":
      runsBat = 4;
      break;
    case "six":
      runsBat = 6;
      break;
    case "wide":
      isLegal = false;
      extraType = "wide";
      extraRuns = 1;
      break;
    case "noball":
      isLegal = false;
      extraType = "noball";
      extraRuns = 1;
      break;
    case "bye":
      extraType = "bye";
      extraRuns = rng() < 0.7 ? 1 : 2;
      break;
    case "legbye":
      extraType = "legbye";
      extraRuns = rng() < 0.7 ? 1 : 2;
      break;
    case "caught": {
      const fielderIdx = Math.floor(rng() * state.bowlingTeam.players.length);
      wicket = {
        kind: "caught",
        playerOut: state.striker,
        fielder: state.bowlingTeam.players[fielderIdx]!
      };
      break;
    }
    case "bowled":
    case "lbw":
    case "stumped":
      wicket = {
        kind: outcome,
        playerOut: state.striker
      };
      break;
    case "run_out": {
      const runsCompleted = rng() < 0.5 ? 0 : 1;
      const outPlayer = rng() < 0.5 ? state.striker : state.nonStriker;
      const fielderIdx = Math.floor(rng() * state.bowlingTeam.players.length);
      runsBat = runsCompleted;
      wicket = {
        kind: "run_out",
        playerOut: outPlayer,
        runsCompleted,
        fielder: state.bowlingTeam.players[fielderIdx]!
      };
      break;
    }
  }

  return {
    type: "ball",
    seq: state.lastSeq + 1,
    cycle: state.cycle,
    innings: state.innings,
    over: state.over,
    ball: isLegal ? state.ballInOver + 1 : state.ballInOver,
    isLegal,
    striker: state.striker,
    nonStriker: state.nonStriker,
    bowler,
    runsBat,
    extraType,
    extraRuns,
    wicket
  };
}
