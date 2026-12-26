import { zodResolver } from "@hookform/resolvers/zod";
import {
  AuthResponseSchema,
  LoginRequestSchema,
  SignupRequestSchema,
  type LoginRequest,
  type SignupRequest
} from "@krikbuzz/shared";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, HttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";

export function LoginPage() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<LoginRequest>({
    resolver: zodResolver(LoginRequestSchema),
    defaultValues: { email: "", password: "" }
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const raw = await apiRequest<unknown>("/api/auth/login", {
        method: "POST",
        body: values
      });
      const parsed = AuthResponseSchema.parse(raw);
      setSession(parsed.token, parsed.user);
      void navigate("/live");
    } catch (err) {
      setServerError(
        err instanceof HttpError ? err.message : "Unable to sign in right now."
      );
    }
  });

  return (
    <section aria-labelledby="login-heading" className="mx-auto max-w-md space-y-4">
      <div className="space-y-1">
        <h1 id="login-heading" className="text-2xl font-black lowercase tracking-tight sm:text-3xl">
          Sign in
        </h1>
        <p className="text-sm text-muted-foreground">
          Access predictions, live chat, and Ask the Match.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Welcome back</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
            {serverError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {serverError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "login-email-error" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="login-email-error" className="text-xs text-destructive">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? "login-password-error" : undefined
                }
                {...register("password")}
              />
              {errors.password && (
                <p id="login-password-error" className="text-xs text-destructive">
                  {errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Signing in…" : "Sign in"}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              New here?{" "}
              <Link to="/signup" className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-2">
                Create account
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<SignupRequest>({
    resolver: zodResolver(SignupRequestSchema),
    defaultValues: { name: "", email: "", password: "" }
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const raw = await apiRequest<unknown>("/api/auth/signup", {
        method: "POST",
        body: values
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
    }
  });

  return (
    <section aria-labelledby="signup-heading" className="mx-auto max-w-md space-y-4">
      <div className="space-y-1">
        <h1 id="signup-heading" className="text-2xl font-black lowercase tracking-tight sm:text-3xl">
          Create account
        </h1>
        <p className="text-sm text-muted-foreground">
          Join Krikbuzz Live to predict overs and chat with fans.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Fan signup</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
            {serverError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {serverError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="signup-name">Name</Label>
              <Input
                id="signup-name"
                type="text"
                autoComplete="name"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "signup-name-error" : undefined}
                {...register("name")}
              />
              {errors.name && (
                <p id="signup-name-error" className="text-xs text-destructive">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-email">Email</Label>
              <Input
                id="signup-email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "signup-email-error" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="signup-email-error" className="text-xs text-destructive">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-password">Password</Label>
              <Input
                id="signup-password"
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? "signup-password-error" : undefined
                }
                {...register("password")}
              />
              {errors.password && (
                <p id="signup-password-error" className="text-xs text-destructive">
                  {errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Creating account…" : "Create account"}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              Already have an account?{" "}
              <Link to="/login" className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-2">
                Sign in
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
