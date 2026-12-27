import type { CommentaryMessage } from "@krikbuzz/shared";
import { useEffect, useMemo } from "react";
import { Link } from "react-router";
import { WicketPushButton } from "@/components/WicketPushButton";
import { useLiveMatch } from "@/hooks/useLiveMatch";
import {
  loadScorecardSnapshot,
  saveScorecardSnapshot
} from "@/lib/offline-cache";
import { useOnlineStatus } from "@/lib/use-online-status";
import {
  LivePage as KrikbuzzLivePage,
  Notice,
  Scoreboard
} from "@/ui/KrikbuzzUI";
import {
  connectionMessage,
  getThisOverBalls,
  mapBall,
  mapScore
} from "@/ui/mappers";

interface LivePageProps {
  commentaryBySeq?: Record<number, CommentaryMessage>;
  enableSocket?: boolean;
}

export function LivePage({
  commentaryBySeq: externalCommentary,
  enableSocket = true
}: LivePageProps) {
  const {
    match,
    balls,
    commentaryBySeq,
    latestSummary,
    connectionStatus,
    loading,
    error,
    retry
  } = useLiveMatch({
    enableSocket,
    externalCommentary
  });
  const effectiveStatus = useOnlineStatus(
    connectionStatus === "reconnecting" ? "reconnecting" : undefined
  );
  const connText = connectionMessage(effectiveStatus);

  useEffect(() => {
    if (match) {
      saveScorecardSnapshot(match);
    }
  }, [match]);

  const cached =
    !match && (error || effectiveStatus === "offline")
      ? loadScorecardSnapshot()
      : null;

  const mappedBalls = useMemo(
    () =>
      [...balls]
        .sort((a, b) => b.seq - a.seq)
        .map((b) => mapBall(b, commentaryBySeq)),
    [balls, commentaryBySeq]
  );

  const thisOver = useMemo(
    () => (match ? getThisOverBalls(balls, match, commentaryBySeq) : []),
    [balls, match, commentaryBySeq]
  );

  const score = useMemo(() => (match ? mapScore(match) : null), [match]);

  const side = match ? (
    <>
      <section className="kb-card kb-col">
        <h2>{match.score.target !== null ? "This chase" : "This innings"}</h2>
        <div className="kb-col" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>
            {Math.max(10 - match.score.wickets, 0)} wickets in hand
          </p>
          <p style={{ margin: 0 }}>
            {Math.max(match.oversPerInnings * 6 - match.score.legalBalls, 0)}{" "}
            balls left
          </p>
        </div>
        <Link to="/predict" className="kb-btn primary">
          Predict next over
        </Link>
        <Link to="/ask" className="kb-btn">
          Ask the match
        </Link>
        <WicketPushButton />
      </section>
      {connText && <Notice text={connText} />}
      {latestSummary && (
        <section className="kb-card kb-col" aria-label="Innings summary">
          <h2>Innings {latestSummary.innings} summary</h2>
          <p style={{ margin: 0 }}>{latestSummary.text}</p>
        </section>
      )}
    </>
  ) : null;

  if (loading) {
    return (
      <div className="kb-col">
        <h1>Live match</h1>
        {connText && <Notice text={connText} />}
        <Notice text="Loading match…" />
      </div>
    );
  }

  if (error && !cached) {
    return (
      <div className="kb-col">
        <h1>Live match</h1>
        {connText && <Notice text={connText} />}
        <Notice text={error} role="alert" onRetry={retry} />
      </div>
    );
  }

  if (cached) {
    const time = new Date(cached.savedAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit"
    });
    return (
      <div className="kb-col">
        <Notice
          text={`Offline scorecard · Last updated ${time}`}
          onRetry={retry}
        />
        <Scoreboard s={mapScore(cached.match)} thisOver={[]} />
      </div>
    );
  }

  if (!match || !score) {
    return (
      <div className="kb-col">
        <h1>Live match</h1>
        {connText && <Notice text={connText} />}
        <Notice text="No live match is available right now." />
      </div>
    );
  }

  return (
    <KrikbuzzLivePage
      score={score}
      balls={mappedBalls}
      thisOver={thisOver}
      side={side}
    />
  );
}
