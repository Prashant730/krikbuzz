import {
  createInitialMatchState,
  formatOvers,
  getMatchTeams,
  replayBalls,
  type BallMessage,
  type CommentaryMessage,
  type MatchSummary
} from "@krikbuzz/shared";
import { useEffect, useMemo } from "react";
import { Link } from "react-router";
import { WicketPushButton } from "@/components/WicketPushButton";
import { useLiveMatch, type UseLiveMatchResult } from "@/hooks/useLiveMatch";
import { useOptionalLiveMatchContext } from "@/lib/live-match-context";
import {
  loadScorecardSnapshot,
  saveScorecardSnapshot
} from "@/lib/offline-cache";
import { useOnlineStatus } from "@/lib/use-online-status";
import { Notice, Scoreboard, type CreaseStats } from "@/ui/KrikbuzzUI";
import { PitchsideLive, type ScorecardViewData } from "@/ui/Pitchside";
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

function buildMatchDetails(
  match: MatchSummary,
  balls: BallMessage[]
): {
  crease: CreaseStats | null;
  scorecard: ScorecardViewData | null;
  previousInnings: ScorecardViewData | null;
} {
  if (balls.length === 0) {
    return { crease: null, scorecard: null, previousInnings: null };
  }
  try {
    const sorted = [...balls].sort((a, b) => a.seq - b.seq);
    const { teamA, teamB } = getMatchTeams(match.id);
    const base = createInitialMatchState({
      teamA,
      teamB,
      cycle: match.cycle,
      oversPerInnings: match.oversPerInnings,
      lastSeq: match.cycleStartSeq
    });
    const state = replayBalls(base, sorted);
    const striker = state.batters[state.striker];
    const nonStriker = state.batters[state.nonStriker];
    const bowler = state.bowlers[state.bowler];
    const bowlerHasBowled =
      bowler !== undefined &&
      (bowler.legalBalls > 0 ||
        bowler.runsConceded > 0 ||
        bowler.wides > 0 ||
        bowler.noBalls > 0);
    const crease: CreaseStats | null =
      striker && nonStriker
        ? {
            striker: {
              name: striker.name,
              runs: striker.runs,
              balls: striker.ballsFaced
            },
            nonStriker: {
              name: nonStriker.name,
              runs: nonStriker.runs,
              balls: nonStriker.ballsFaced
            },
            ...(bowler && bowlerHasBowled
              ? {
                  bowler: {
                    name: bowler.name,
                    wickets: bowler.wickets,
                    runs: bowler.runsConceded,
                    overs: formatOvers(bowler.legalBalls)
                  }
                }
              : {})
          }
        : null;
    const extrasTotal =
      state.extras.wide +
      state.extras.noball +
      state.extras.bye +
      state.extras.legbye;
    const scorecard: ScorecardViewData = {
      battingTeam: state.battingTeam.name,
      bowlingTeam: state.bowlingTeam.name,
      batters: Object.values(state.batters),
      bowlers: Object.values(state.bowlers),
      extrasTotal,
      extrasDetail: `wd ${state.extras.wide}, nb ${state.extras.noball}, b ${state.extras.bye}, lb ${state.extras.legbye}`,
      totalRuns: state.runs,
      wickets: state.wickets,
      overs: formatOvers(state.legalBalls)
    };
    const prev = state.innings1Summary;
    const previousInnings: ScorecardViewData | null =
      state.innings === 2 && prev
        ? {
            battingTeam: prev.team,
            bowlingTeam: state.teamB.name,
            batters: Object.values(prev.batters),
            bowlers: Object.values(prev.bowlers),
            extrasTotal:
              prev.extras.wide +
              prev.extras.noball +
              prev.extras.bye +
              prev.extras.legbye,
            extrasDetail: `wd ${prev.extras.wide}, nb ${prev.extras.noball}, b ${prev.extras.bye}, lb ${prev.extras.legbye}`,
            totalRuns: prev.runs,
            wickets: prev.wickets,
            overs: formatOvers(prev.legalBalls)
          }
        : null;
    return { crease, scorecard, previousInnings };
  } catch {
    return { crease: null, scorecard: null, previousInnings: null };
  }
}

function LivePageView({ live }: { live: UseLiveMatchResult }) {
  const {
    match,
    balls,
    commentaryBySeq,
    latestSummary,
    connectionStatus,
    loading,
    error,
    retry
  } = live;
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
  const { crease, scorecard, previousInnings } = useMemo(
    () =>
      match
        ? buildMatchDetails(match, balls)
        : { crease: null, scorecard: null, previousInnings: null },
    [match, balls]
  );

  const nextOverNumber = (() => {
    if (!match) return null;
    if (match.score.status === "completed" || match.score.status === "innings_break") {
      return 1;
    }
    const currentOver = Math.min(
      match.oversPerInnings,
      Math.floor(match.score.legalBalls / 6) + 1
    );
    return currentOver < match.oversPerInnings ? currentOver + 1 : 1;
  })();

  const side = match ? (
    <>
      {nextOverNumber !== null && (
          <section className="kb-card kb-col" style={{ gap: 10 }}>
            <h2 style={{ marginBottom: 0 }}>Call over {nextOverNumber}</h2>
            <div className="kb-muted" style={{ fontSize: 14 }}>
              10 points exact, 3 one bucket off
            </div>
            <div className="kb-call-list">
              {(["0-5", "6-10", "11+"] as const).map((bucket) => (
                <Link key={bucket} to="/predict" className="kb-call-btn">
                  <span>{bucket} runs</span>
                  <span className="kb-muted">Pick →</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      <section className="kb-card kb-col" style={{ gap: 10 }}>
        <h2 style={{ marginBottom: 0 }}>
          {match.score.target !== null ? "This chase" : "This innings"}
        </h2>
        <div className="kb-col" style={{ gap: 4 }}>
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
    <PitchsideLive
      score={score}
      raw={balls}
      feed={mappedBalls}
      thisOver={thisOver}
      crease={crease}
      scorecard={scorecard}
      previousInnings={previousInnings}
      side={side}
    />
  );
}

function StandaloneLivePage({
  commentaryBySeq: externalCommentary,
  enableSocket = true
}: LivePageProps) {
  const live = useLiveMatch({ enableSocket, externalCommentary });
  return <LivePageView live={live} />;
}

export function LivePage(props: LivePageProps) {
  const ctx = useOptionalLiveMatchContext();
  if (ctx && !props.commentaryBySeq && props.enableSocket !== false) {
    return <LivePageView live={ctx.live} />;
  }
  return <StandaloneLivePage {...props} />;
}
