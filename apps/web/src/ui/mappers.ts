import type {
  BallMessage,
  CommentaryMessage,
  MatchSummary
} from "@krikbuzz/shared";
import type { Ball, Score } from "./KrikbuzzUI";

export function describeBall(ball: BallMessage): string {
  if (ball.wicket) {
    return `Wicket! ${ball.wicket.playerOut} (${ball.wicket.kind.replace("_", " ")})`;
  }
  if (ball.extraType === "wide") {
    return `Wide (+${ball.extraRuns})`;
  }
  if (ball.extraType === "noball") {
    return `No ball (+${ball.extraRuns}${ball.runsBat > 0 ? `, ${ball.runsBat} bat` : ""})`;
  }
  if (ball.extraType === "bye") {
    return `${ball.extraRuns} bye${ball.extraRuns === 1 ? "" : "s"}`;
  }
  if (ball.extraType === "legbye") {
    return `${ball.extraRuns} leg bye${ball.extraRuns === 1 ? "" : "s"}`;
  }
  if (ball.runsBat === 6) return "Six runs";
  if (ball.runsBat === 4) return "Four runs";
  if (ball.runsBat === 0) return "Dot ball";
  return `${ball.runsBat} run${ball.runsBat === 1 ? "" : "s"}`;
}

export function mapScore(match: MatchSummary): Score {
  const { score } = match;
  const maxBalls = match.oversPerInnings * 6;
  const isChasing = score.innings === 2 && score.target !== null;
  return {
    batting: score.battingTeam,
    bowling: score.bowlingTeam,
    runs: score.runs,
    wickets: score.wickets,
    overs: score.overs,
    runRate: score.runRate,
    status: score.status,
    ...(score.result ? { result: score.result } : {}),
    ...(score.status === "innings_break" && score.target !== null
      ? { nextTarget: score.target }
      : {}),
    ...(isChasing && score.target !== null ? { target: score.target } : {}),
    ...(isChasing && score.requiredRunRate !== null
      ? { requiredRate: score.requiredRunRate }
      : {}),
    ballsLeft: Math.max(maxBalls - score.legalBalls, 0),
    legalBalls: score.legalBalls,
    totalBalls: maxBalls
  };
}

export function mapBall(
  ball: BallMessage,
  commentaryBySeq: Record<number, CommentaryMessage> = {}
): Ball {
  const commentary = commentaryBySeq[ball.seq];
  return {
    seq: ball.seq,
    over: ball.over,
    ball: ball.ball,
    striker: ball.striker,
    bowler: ball.bowler,
    runsBat: ball.runsBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    wicket: ball.wicket,
    commentary:
      commentary?.text ??
      `Over ${ball.over - 1}.${ball.ball}: ${describeBall(ball)}, ${ball.bowler} to ${ball.striker}.`
  };
}

export function getThisOverBalls(
  balls: readonly BallMessage[],
  match: MatchSummary,
  commentaryBySeq: Record<number, CommentaryMessage> = {}
): Ball[] {
  if (match.score.status !== "live") return [];
  const currentOver = Math.min(
    match.oversPerInnings,
    Math.floor(match.score.legalBalls / 6) + 1
  );
  return balls
    .filter((b) => b.innings === match.score.innings && b.over === currentOver)
    .sort((a, b) => a.seq - b.seq)
    .map((b) => mapBall(b, commentaryBySeq));
}

export function connectionMessage(
  status: "online" | "offline" | "reconnecting"
): string | null {
  if (status === "offline") {
    return "You are offline. Live updates will resume when reconnected.";
  }
  if (status === "reconnecting") {
    return "Reconnecting to live feed…";
  }
  return null;
}
