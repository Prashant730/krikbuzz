import { useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { Radio, Shield, Target, MessageSquare, Sparkles, Trophy } from "lucide-react";
import { Virtuoso } from "react-virtuoso";
import "./krikbuzz-ui.css";

export type Ball = {
  seq: number;
  over: number;
  ball: number;
  striker: string;
  bowler: string;
  runsBat: number;
  extraType: string | null;
  extraRuns: number;
  wicket: unknown;
  commentary?: string;
};

export type CreaseStats = {
  striker: { name: string; runs: number; balls: number };
  nonStriker: { name: string; runs: number; balls: number };
  bowler?: { name: string; wickets: number; runs: number; overs: string };
};

export type Score = {
  batting: string;
  bowling: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  status?: "live" | "innings_break" | "completed";
  result?: string;
  nextTarget?: number;
  target?: number;
  requiredRate?: number;
  ballsLeft?: number;
  legalBalls?: number;
  totalBalls?: number;
};

const overLabel = (b: Ball) => `${b.over - 1}.${b.ball}`;

export function formatBallBadge(b: Pick<Ball, "runsBat" | "extraType" | "extraRuns" | "wicket">): {
  text: string;
  kind: string;
  label: string;
} {
  const total = b.runsBat + b.extraRuns;
  const extraText =
    b.extraType === "wide"
      ? total === 1
        ? "Wd"
        : `${total}Wd`
      : b.extraType === "noball"
        ? total === 1
          ? "Nb"
          : `${total}Nb`
        : b.extraType === "bye"
          ? `${total}B`
          : b.extraType === "legbye"
            ? `${total}Lb`
            : String(total);
  const [text, kind] = b.wicket
    ? ["W", "wicket"]
    : b.extraType
      ? [extraText, "extra"]
      : [String(total), total === 6 ? "six" : total === 4 ? "four" : ""];
  const label = b.wicket ? "Wicket" : `${total} ${b.extraType ?? "runs"}`;
  return { text, kind, label };
}

function BallDot({ b }: { b: Ball }) {
  const { text, kind, label } = formatBallBadge(b);
  return (
    <span className={`kb-ball ${kind}`} role="img" aria-label={label}>
      {text}
    </span>
  );
}

const tabs = [
  ["/live", "Live", Radio],
  ["/predict", "Predict", Target],
  ["/chat", "Chat", MessageSquare],
  ["/ask", "Ask", Sparkles],
  ["/leaders", "Leaders", Trophy]
] as const;

const adminTab = ["/admin", "Admin", Shield] as const;

export function Shell({
  children,
  actions,
  statusLabel = "Live",
  statusOffline = false,
  showAdminTab = false
}: {
  children: ReactNode;
  actions?: ReactNode;
  statusLabel?: string;
  statusOffline?: boolean;
  showAdminTab?: boolean;
}) {
  const navTabs = showAdminTab ? [...tabs, adminTab] : tabs;
  return (
    <div className="kb">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="kb-top">
        <Link to="/live" className="kb-brand">
          krik<b>buzz</b>
        </Link>
        <span className={`kb-live-dot${statusOffline ? " offline" : ""}`}>
          <span aria-hidden="true">●</span> {statusLabel}
        </span>
        <span className="kb-spacer" />
        <div className="kb-header-actions">{actions}</div>
      </header>
      <main id="main-content" className="kb-main">
        <nav
          className={`kb-nav${showAdminTab ? " kb-nav--6" : ""}`}
          aria-label="Main"
        >
          {navTabs.map(([to, name, Icon]) => (
            <NavLink key={to} to={to} end>
              <Icon size={16} aria-hidden />
              {name}
            </NavLink>
          ))}
        </nav>
        {children}
      </main>
    </div>
  );
}

export function Notice({
  text,
  role = "status",
  onRetry
}: {
  text: string;
  role?: "status" | "alert";
  onRetry?: () => void;
}) {
  return (
    <div className="kb-card kb-col" role={role}>
      <p style={{ margin: 0 }}>{text}</p>
      {onRetry && (
        <div>
          <button type="button" className="kb-btn" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

export function Scoreboard({
  s,
  thisOver,
  crease
}: {
  s: Score;
  thisOver: Ball[];
  crease?: CreaseStats | null;
}) {
  const need = s.target !== undefined ? Math.max(s.target - s.runs, 0) : null;
  const legal = thisOver.filter(
    (b) => !["wide", "noball"].includes(b.extraType ?? "")
  ).length;
  return (
    <section className="kb-score" aria-label="Scoreboard">
      <div className="kb-score-top">
        <div>
          <div className="kb-soft">
            {s.target !== undefined
              ? `${s.batting}, chasing ${s.bowling}`
              : `${s.batting} batting against ${s.bowling}`}
          </div>
          <h1>
            <span data-testid="score-total">
              {s.runs}/{s.wickets}
            </span>
            <span className="kb-score-overs">{s.overs} overs</span>
          </h1>
        </div>

        <div className="kb-score-chase">
          {s.status === "completed" && s.result ? (
            <div className="kb-score-need">{s.result}</div>
          ) : s.status === "innings_break" ? (
            <div className="kb-score-need">
              Innings break
              {s.nextTarget !== undefined ? ` · Target ${s.nextTarget}` : ""}
            </div>
          ) : need !== null && s.target !== undefined ? (
            <>
              <div className="kb-score-need">
                {need} needed
                {s.ballsLeft !== undefined && ` from ${s.ballsLeft} balls`}
              </div>
              <div
                className="kb-bar"
                role="img"
                aria-label={`${s.runs} of ${s.target} runs`}
              >
                <i
                  style={{
                    width: `${Math.min((s.runs / s.target) * 100, 100)}%`
                  }}
                />
              </div>
            </>
          ) : s.legalBalls !== undefined && s.totalBalls !== undefined && s.totalBalls > 0 ? (
            <>
              <div className="kb-score-need">
                {s.ballsLeft ?? Math.max(s.totalBalls - s.legalBalls, 0)} balls left in innings
              </div>
              <div
                className="kb-bar"
                role="img"
                aria-label={`${s.legalBalls} of ${s.totalBalls} balls bowled`}
              >
                <i
                  style={{
                    width: `${Math.min((s.legalBalls / s.totalBalls) * 100, 100)}%`
                  }}
                />
              </div>
            </>
          ) : null}
          <div className="kb-score-meta">
            {s.target !== undefined ? (
              <span>Target {s.target}</span>
            ) : s.nextTarget !== undefined ? (
              <span>1st innings complete</span>
            ) : (
              s.totalBalls !== undefined && <span>1st innings · {s.totalBalls / 6} ov</span>
            )}
            <span>Run rate {s.runRate.toFixed(2)}</span>
            {s.requiredRate !== undefined && (
              <span>Required {s.requiredRate.toFixed(2)}</span>
            )}
          </div>
        </div>

        {crease && (
          <div className="kb-score-crease" aria-label="Batters and bowler">
            <div>
              <strong>{crease.striker.name} *</strong>
              <span>
                {crease.striker.runs} ({crease.striker.balls})
              </span>
            </div>
            <div>
              <span>{crease.nonStriker.name}</span>
              <span>
                {crease.nonStriker.runs} ({crease.nonStriker.balls})
              </span>
            </div>
            {crease.bowler && (
              <div className="kb-soft">
                <span>{crease.bowler.name}</span>
                <span>
                  {crease.bowler.wickets}/{crease.bowler.runs} ({crease.bowler.overs})
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="kb-score-over">
        <span style={{ marginRight: 4 }}>This over</span>
        {thisOver.map((b) => (
          <BallDot key={b.seq} b={b} />
        ))}
        {Array.from({ length: Math.max(6 - legal, 0) }, (_, i) => (
          <span
            key={i}
            className="kb-ball todo"
            aria-label="Ball to come"
            role="img"
          />
        ))}
      </div>
    </section>
  );
}

/** balls: newest first */
export function BallFeed({
  balls,
  controls,
  emptyText = "Waiting for the first ball."
}: {
  balls: Ball[];
  controls?: ReactNode;
  emptyText?: string;
}) {
  if (!balls.length && !controls) return <Notice text={emptyText} />;
  const latest = balls[0];
  return (
    <section className="kb-card" aria-label="Ball by ball">
      <h2>Ball by ball</h2>
      {controls}
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="ball-live-status"
      >
        {latest?.commentary ?? ""}
      </p>
      {balls.length ? (
        <div className="kb-virtuoso">
          <Virtuoso
            style={{ height: "100%" }}
            data={balls}
            computeItemKey={(_, b) => b.seq}
            itemContent={(_, b) => (
              <article className="kb-item">
                <BallDot b={b} />
                <div style={{ flex: 1 }}>
                  <strong>
                    {b.bowler} to {b.striker}
                  </strong>
                  <div className="kb-muted">{b.commentary}</div>
                </div>
                <span className="kb-muted">{overLabel(b)}</span>
              </article>
            )}
          />
        </div>
      ) : (
        <p className="kb-muted" style={{ margin: "12px 0 0" }}>
          {emptyText}
        </p>
      )}
    </section>
  );
}

function Hero({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="kb-hero">
      <h1>{title}</h1>
      <div>{children}</div>
    </header>
  );
}

const BUCKETS = [
  ["0-5", "Tight over"],
  ["6-10", "Steady over"],
  ["11+", "Big over"]
] as const;

export function Predict({
  over,
  picked,
  locked,
  message,
  messageTone = "info",
  disabled,
  onPick
}: {
  over: number;
  picked?: string;
  locked?: boolean;
  message?: string;
  messageTone?: "info" | "highlight";
  disabled?: boolean;
  onPick: (bucket: string) => void;
}) {
  return (
    <section className="kb-col">
      <Hero title={`Predict over ${over}`}>
        {locked
          ? "Locked. This over has started."
          : "How many runs will it bring? 10 points if right, 3 if one bucket off."}
      </Hero>
      <div className="kb-buckets">
        {BUCKETS.map(([bucket, hint]) => (
          <button
            key={bucket}
            type="button"
            className="kb-bucket"
            aria-pressed={picked === bucket}
            disabled={disabled || locked || !!picked}
            onClick={() => onPick(bucket)}
          >
            <b>{bucket}</b>{" "}
            <span>{picked === bucket ? "Your pick" : hint}</span>
          </button>
        ))}
      </div>
      {message && (
        <p
          role="status"
          className={messageTone === "highlight" ? "kb-answer" : "kb-muted"}
          style={{ margin: 0 }}
        >
          {message}
        </p>
      )}
    </section>
  );
}

function SendForm({
  label,
  button,
  busy,
  disabled,
  value,
  onValueChange,
  extra,
  onSend
}: {
  label: string;
  button: string;
  busy?: boolean;
  disabled?: boolean;
  value?: string;
  onValueChange?: (text: string) => void;
  extra?: ReactNode;
  onSend: (text: string) => Promise<unknown>;
}) {
  const [internalText, setInternalText] = useState("");
  const text = value !== undefined ? value : internalText;
  const setText = onValueChange ?? setInternalText;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy || disabled) return;
    try {
      await onSend(text.trim());
      setText("");
    } catch {
      /* keep text; parent shows the error */
    }
  };
  return (
    <form className="kb-form" onSubmit={(e) => void submit(e)}>
      <input
        className="kb-input"
        aria-label={label}
        placeholder={label}
        maxLength={300}
        disabled={busy || disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {extra}
      <button type="submit" className="kb-btn primary" disabled={busy || disabled}>
        {button}
      </button>
    </form>
  );
}

export function Chat({
  messages,
  error,
  disabled,
  actions,
  onSend
}: {
  messages: { id: string | number; name: string; text: string }[];
  error?: string;
  disabled?: boolean;
  actions?: ReactNode;
  onSend: (t: string) => Promise<unknown>;
}) {
  return (
    <section className="kb-col kb-narrow">
      <Hero title="Fan chat">
        Cheer with other fans. Up to 5 messages every 10 seconds.
      </Hero>
      <div
        className="kb-card kb-chat-log"
        role="log"
        aria-label="Chat messages"
      >
        <div className="kb-chat-inner">
          {messages.length ? (
            messages.map((m) => (
              <div key={m.id} className="kb-msg">
                <span className="kb-avatar" aria-hidden>
                  {m.name.slice(0, 1).toUpperCase()}
                </span>
                <div style={{ minWidth: 0 }}>
                  <strong>{m.name}</strong>
                  <div>{m.text}</div>
                </div>
              </div>
            ))
          ) : (
            <p className="kb-muted">No messages yet. Start the chat.</p>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="kb-alert">
          {error}
        </p>
      )}
      {!actions && (
        <div className="kb-row">
          {["What a shot!", "Huge six!", "Come on!"].map((text) => (
            <button
              key={text}
              type="button"
              className="kb-btn"
              disabled={disabled}
              onClick={() => void onSend(text).catch(() => {})}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {actions ?? (
        <SendForm
          label="Write a message"
          button="Send"
          disabled={disabled}
          onSend={onSend}
        />
      )}
    </section>
  );
}

export function Ask({
  answer,
  busy,
  error,
  disabled,
  question,
  onQuestionChange,
  side,
  actions,
  onAsk
}: {
  answer?: string;
  busy?: boolean;
  error?: string;
  disabled?: boolean;
  question?: string;
  onQuestionChange?: (q: string) => void;
  side?: ReactNode;
  actions?: ReactNode;
  onAsk: (q: string) => Promise<unknown>;
}) {
  return (
    <section className="kb-col kb-narrow">
      <Hero title="Ask the match">Answers come from the live scorecard.</Hero>
      {actions ?? (
        <SendForm
          label="Who is the top scorer?"
          button="Ask"
          busy={busy}
          disabled={disabled}
          value={question}
          onValueChange={onQuestionChange}
          extra={side}
          onSend={onAsk}
        />
      )}
      <p
        role="status"
        className={busy || answer ? "kb-answer" : undefined}
        style={{ margin: 0 }}
      >
        {busy ? "Checking the scorecard…" : answer}
      </p>
      {error && (
        <p role="alert" className="kb-alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function Leaders({
  rows
}: {
  rows: { rank?: number; name: string; points: number }[];
}) {
  if (!rows.length) {
    return (
      <section className="kb-col kb-narrow">
        <Hero title="Leaderboard">
          10 points for the right bucket, 3 for the next one.
        </Hero>
        <Notice text="No points yet. Make a prediction to join." />
      </section>
    );
  }
  return (
    <section className="kb-col kb-narrow">
      <Hero title="Leaderboard">
        10 points for the right bucket, 3 for the next one.
      </Hero>
      <ol className="kb-board">
        {rows.map((r, i) => {
          const rank = r.rank ?? i + 1;
          return (
            <li
              key={`${r.name}-${i}`}
              className={rank === 1 ? "is-first" : rank <= 3 ? "is-top" : undefined}
            >
              <span className="kb-avatar" aria-hidden>
                {rank}
              </span>
              <strong>{r.name}</strong>
              <span>{r.points} points</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function AuthForm({
  mode,
  busy,
  error,
  fieldErrors,
  footer,
  onSubmit
}: {
  mode: "login" | "signup";
  busy?: boolean;
  error?: string;
  fieldErrors?: Partial<Record<"name" | "email" | "password", string>>;
  footer?: ReactNode;
  onSubmit: (v: { email: string; password: string; name?: string }) => void;
}) {
  const fields = [
    ...(mode === "signup" ? ([["name", "text", "Name", "name"]] as const) : []),
    ["email", "email", "Email", "email"] as const,
    [
      "password",
      "password",
      "Password",
      mode === "login" ? "current-password" : "new-password"
    ] as const
  ];
  return (
    <form
      className="kb-card kb-col kb-narrow"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(
          Object.fromEntries(new FormData(e.currentTarget)) as {
            email: string;
            password: string;
            name?: string;
          }
        );
      }}
    >
      <h1>{mode === "login" ? "Sign in" : "Create account"}</h1>
      {fields.map(([name, type, label, autoComplete]) => {
        const msg = fieldErrors?.[name];
        const inputId = `${mode}-${name}`;
        const errId = `${mode}-${name}-error`;
        return (
          <div key={name} className="kb-label">
            <label htmlFor={inputId}>{label}</label>
            <input
              id={inputId}
              className="kb-input"
              name={name}
              type={type}
              autoComplete={autoComplete}
              required
              minLength={name === "password" && mode === "signup" ? 8 : undefined}
              aria-invalid={Boolean(msg)}
              aria-describedby={msg ? errId : undefined}
            />
            {msg && (
              <span
                id={errId}
                role="alert"
                className="kb-muted"
                style={{ color: "var(--red)" }}
              >
                {msg}
              </span>
            )}
          </div>
        );
      })}
      {error && (
        <p role="alert" className="kb-alert">
          {error}
        </p>
      )}
      <button type="submit" className="kb-btn primary" disabled={busy}>
        {busy
          ? mode === "login"
            ? "Signing in…"
            : "Creating account…"
          : mode === "login"
            ? "Sign in"
            : "Create account"}
      </button>
      {footer}
    </form>
  );
}
