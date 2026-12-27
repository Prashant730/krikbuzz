import {
  AuthResponseSchema,
  LoginRequestSchema,
  SignupRequestSchema
} from "@krikbuzz/shared";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiRequest, HttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { AuthForm } from "@/ui/KrikbuzzUI";

type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;

function collectFieldErrors(
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (key === "name" || key === "email" || key === "password") {
      if (!out[key]) out[key] = issue.message;
    }
  }
  return out;
}

export function LoginPage() {
  const navigate = useNavigate();
  const { setSession, authNotice, clearSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const handleSubmit = async (values: { email: string; password: string }) => {
    setServerError(null);
    const parsedInput = LoginRequestSchema.safeParse(values);
    if (!parsedInput.success) {
      setFieldErrors(collectFieldErrors(parsedInput.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const raw = await apiRequest<unknown>("/api/auth/login", {
        method: "POST",
        body: parsedInput.data
      });
      const parsed = AuthResponseSchema.parse(raw);
      setSession(parsed.token, parsed.user);
      void navigate("/live");
    } catch (err) {
      setServerError(
        err instanceof HttpError ? err.message : "Unable to sign in right now."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kb-col kb-narrow">
      {authNotice && (
        <div className="kb-alert kb-row" role="alert" style={{ justifyContent: "space-between" }}>
          <span>{authNotice}</span>
          <button type="button" className="kb-btn" onClick={() => clearSession()}>
            Dismiss
          </button>
        </div>
      )}
      <AuthForm
        mode="login"
        busy={busy}
        error={serverError ?? undefined}
        fieldErrors={fieldErrors}
        footer={
          <p className="kb-muted" style={{ margin: 0, textAlign: "center" }}>
            New here?{" "}
            <Link to="/signup" className="kb-link">
              Create account
            </Link>
          </p>
        }
        onSubmit={(v) => void handleSubmit(v)}
      />
    </div>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const handleSubmit = async (values: {
    email: string;
    password: string;
    name?: string;
  }) => {
    setServerError(null);
    const parsedInput = SignupRequestSchema.safeParse({
      name: values.name ?? "",
      email: values.email,
      password: values.password
    });
    if (!parsedInput.success) {
      setFieldErrors(collectFieldErrors(parsedInput.error.issues));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const raw = await apiRequest<unknown>("/api/auth/signup", {
        method: "POST",
        body: parsedInput.data
      });
      const parsed = AuthResponseSchema.parse(raw);
      setSession(parsed.token, parsed.user);
      void navigate("/live");
    } catch (err) {
      setServerError(
        err instanceof HttpError
          ? err.message
          : "Unable to create account right now."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthForm
      mode="signup"
      busy={busy}
      error={serverError ?? undefined}
      fieldErrors={fieldErrors}
      footer={
        <p className="kb-muted" style={{ margin: 0, textAlign: "center" }}>
          Already have an account?{" "}
          <Link to="/login" className="kb-link">
            Sign in
          </Link>
        </p>
      }
      onSubmit={(v) => void handleSubmit(v)}
    />
  );
}
