import type { BallMessage } from "@krikbuzz/shared";

export interface BallBufferState {
  cycle: number;
  lastSeq: number;
  balls: BallMessage[];
}

export interface MergeResult {
  next: BallBufferState;
  reset: boolean;
  gapFromSeq: number | null;
}

export function buildWsUrl(
  wsBaseUrl: string,
  matchId: string,
  since: number
): string {
  const cleanBase = wsBaseUrl.replace(/\/+$/, "");
  const params = new URLSearchParams({
    matchId,
    since: String(Math.max(0, Math.floor(since)))
  });
  return `${cleanBase}/ws?${params.toString()}`;
}

export function mergeBalls(
  current: BallBufferState,
  incoming: readonly BallMessage[]
): MergeResult {
  if (incoming.length === 0) {
    return { next: current, reset: false, gapFromSeq: null };
  }

  let cycle = current.cycle;
  let reset = false;
  let bySeq = new Map<number, BallMessage>();
  for (const b of current.balls) {
    bySeq.set(b.seq, b);
  }

  let highestCurrentSeq = current.lastSeq;
  let minIncomingGapBase: number | null = null;

  for (const ball of incoming) {
    if (ball.cycle < cycle) {
      continue;
    }
    if (ball.cycle > cycle) {
      cycle = ball.cycle;
      reset = true;
      bySeq = new Map<number, BallMessage>();
      highestCurrentSeq = 0;
      minIncomingGapBase = null;
    }
    if (bySeq.has(ball.seq)) {
      continue;
    }
    // Check gap relative to previous highest seq seen (including cycleStartSeq when buffer is empty)
    if (!reset && highestCurrentSeq > 0 && ball.seq > highestCurrentSeq + 1) {
      if (minIncomingGapBase === null || highestCurrentSeq < minIncomingGapBase) {
        minIncomingGapBase = highestCurrentSeq;
      }
    }
    bySeq.set(ball.seq, ball);
  }

  const balls = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
  const lastSeq = balls.length > 0 ? balls[balls.length - 1]!.seq : current.lastSeq;

  // Verify whether gap was already closed by other items in the same incoming batch
  let gapFromSeq: number | null = null;
  if (minIncomingGapBase !== null) {
    if (balls.length > 0 && balls[0]!.seq > minIncomingGapBase + 1) {
      gapFromSeq = minIncomingGapBase;
    } else {
      for (let i = 1; i < balls.length; i += 1) {
        const prev = balls[i - 1]!;
        const curr = balls[i]!;
        if (curr.seq > prev.seq + 1) {
          gapFromSeq = prev.seq;
          break;
        }
      }
    }
  }

  return {
    next: { cycle, lastSeq, balls },
    reset,
    gapFromSeq
  };
}
