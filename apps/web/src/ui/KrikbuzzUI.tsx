import { useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { Radio, Target, MessageSquare, Sparkles, Trophy } from "lucide-react";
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

export type Score = {
  batting: string;
  bowling: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target?: number;
  requiredRate?: number;
  ballsLeft?: number;
};

const overLabel = (b: Ball) => `${b.over - 1}.${b.ball}`;

function BallDot({ b }: { b: Ball }) {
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

export function Shell({
  children,
  actions
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="kb">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="kb-top">
        <Link to="/live" className="kb-brand">
          Krikbuzz <b>Live</b>
        </Link>
        <nav className="kb-nav" aria-label="Main">
          {tabs.map(([to, name, Icon]) => (
            <NavLink key={to} to={to} end>
              <Icon size={18} aria-hidden />
              {name}
            </NavLink>
          ))}
        </nav>
        <div className="kb-row" style={{ flexWrap: "nowrap" }}>
          {actions}
        </div>
      </header>
      <main id="main-content" className="kb-main">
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

export function Scoreboard({ s, thisOver }: { s: Score; thisOver: Ball[] }) {
  const need = s.target !== undefined ? Math.max(s.target - s.runs, 0) : null;
  const legal = thisOver.filter(
    (b) => !["wide", "noball"].includes(b.extraType ?? "")
  ).length;
  return (
    <section className="kb-score" aria-label="Scoreboard">
      <div className="kb-soft">
        {s.target !== undefined
          ? `${s.batting}, chasing ${s.bowling}`
          : `${s.batting} batting against ${s.bowling}`}
      </div>
      <div className="kb-row" style={{ alignItems: "baseline", gap: 16 }}>
        <h1 data-testid="score-total">
          {s.runs}/{s.wickets}
        </h1>
        <span className="kb-soft">{s.overs} overs</span>
      </div>
      {need !== null && s.target !== undefined && (
        <>
          <strong>
            Need {need} runs
            {s.ballsLeft !== undefined && ` from ${s.ballsLeft} balls`}
          </strong>
          <div className="kb-bar" aria-hidden>
            <i
              style={{
                width: `${Math.min((s.runs / s.target) * 100, 100)}%`
              }}
            />
          </div>
        </>
      )}
      <div className="kb-row kb-soft" style={{ gap: 24 }}>
        {s.target !== undefined && <span>Target {s.target}</span>}
        <span>Run rate {s.runRate.toFixed(2)}</span>
        {s.requiredRate !== undefined && (
          <span>Required {s.requiredRate.toFixed(2)}</span>
        )}
      </div>
      <div className="kb-row">
        <span>This over</span>
        {thisOver.map((b) => (
          <BallDot key={b.seq} b={b} />
        ))}
        {Array.from({ length: Math.max(6 - legal, 0) }, (_, i) => (
          <span key={i} className="kb-ball todo" aria-hidden />
        ))}
      </div>
    </section>
  );
}

/** balls: newest first */
export function BallFeed({ balls }: { balls: Ball[] }) {
  if (!balls.length) return <Notice text="Waiting for the first ball." />;
  const latest = balls[0];
  return (
    <section className="kb-card" aria-label="Ball by ball">
      <h2>Ball by ball</h2>
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="ball-live-status"
      >
        {latest?.commentary ?? ""}
      </p>
      <Virtuoso
        style={{ height: 460 }}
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
    </section>
  );
}

export function Predict({
  over,
  picked,
  locked,
  message,
  disabled,
  onPick
}: {
  over: number;
  picked?: string;
  locked?: boolean;
  message?: string;
  disabled?: boolean;
  onPick: (bucket: string) => void;
}) {
  return (
    <section className="kb-card kb-col">
      <h1>Predict over {over}</h1>
      <span className="kb-muted">
        {locked
          ? "Locked. This over has started."
          : "How many runs will it bring? 10 points if right, 3 if one bucket off."}
      </span>
      <div className="kb-form">
        {["0-5", "6-10", "11+"].map((b) => (
          <button
            key={b}
            type="button"
            className="kb-btn"
            style={{ flex: 1 }}
            aria-pressed={picked === b}
            disabled={disabled || locked || !!picked}
            onClick={() => onPick(b)}
          >
            {b}
          </button>
        ))}
      </div>
      {message && <p role="status" style={{ margin: 0 }}>{message}</p>}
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
    <section className="kb-card kb-col kb-narrow">
      <h1>Fan chat</h1>
      <div
        role="log"
        aria-label="Chat messages"
        style={{
          height: "50dvh",
          overflow: "auto",
          display: "flex",
          flexDirection: "column-reverse"
        }}
      >
        <div>
          {messages.length ? (
            messages.map((m) => (
              <div key={m.id} className="kb-item">
                <div>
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
    <section className="kb-card kb-col">
      <h1>Ask the match</h1>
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
      <p role="status" style={{ margin: 0 }}>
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
  rows: { name: string; points: number }[];
}) {
  if (!rows.length) {
    return (
      <section className="kb-col kb-narrow">
        <h1>Leaderboard</h1>
        <Notice text="No points yet. Make a prediction to join." />
      </section>
    );
  }
  return (
    <section className="kb-card kb-narrow">
      <h1>Leaderboard</h1>
      <ol style={{ paddingLeft: 24, margin: "12px 0 0" }}>
        {rows.map((r, i) => (
          <li key={`${r.name}-${i}`} className="kb-muted">
            <div
              className="kb-item"
              style={{ justifyContent: "space-between", color: "var(--ink)" }}
            >
              <strong>{r.name}</strong>
              <span>{r.points} points</span>
            </div>
          </li>
        ))}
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
              <span id={errId} className="kb-muted" style={{ color: "var(--red)" }}>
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

export function LivePage({
  score,
  balls,
  thisOver,
  side
}: {
  score: Score;
  balls: Ball[];
  thisOver: Ball[];
  side?: ReactNode;
}) {
  return (
    <div className="kb-grid">
      <div className="kb-col">
        <Scoreboard s={score} thisOver={thisOver} />
        <BallFeed balls={balls} />
      </div>
      <aside className="kb-col">{side}</aside>
    </div>
  );
}
