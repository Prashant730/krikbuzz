import {
  LoginRequestSchema,
  SignupRequestSchema,
  type LoginRequest,
  type SignupRequest,
  type User
} from "@krikbuzz/shared";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import { AppError } from "../lib/errors.js";
import { signToken } from "../lib/jwt.js";
import { validateBody } from "../middleware/validate.js";

export interface AuthUserRecord extends User {
  passwordHash: string;
}

export interface AuthUserRepo {
  findByEmail(email: string): Promise<AuthUserRecord | null>;
  findRoleById?(userId: string): Promise<User["role"] | null>;
  createUser(input: {
    email: string;
    passwordHash: string;
    name: string;
  }): Promise<User>;
}

const DUMMY_HASH = bcrypt.hashSync("dummy-timing-password", 10);
const INVALID_CREDENTIALS_MSG = "Invalid email or password";

export function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return "code" in err && (err.code === "P2002" || err.code === "23505");
}

export function createAuthRouter(options: {
  repo: AuthUserRepo;
  jwtSecret: string;
  jwtExpiresIn?: string;
  loginLimiter?: RateLimiterAbstract;
  loginIpLimiter?: RateLimiterAbstract;
  signupLimiter?: RateLimiterAbstract;
}): Router {
  const router = Router();
  const loginLimiter =
    options.loginLimiter ??
    new RateLimiterMemory({
      points: 10,
      duration: 15 * 60
    });
  const loginIpLimiter =
    options.loginIpLimiter ??
    new RateLimiterMemory({
      points: 30,
      duration: 15 * 60
    });
  const signupLimiter =
    options.signupLimiter ??
    new RateLimiterMemory({
      points: 10,
      duration: 60 * 60
    });

  router.post(
    "/auth/signup",
    validateBody(SignupRequestSchema),
    async (req, res) => {
      try {
        await signupLimiter.consume(req.ip ?? "unknown");
      } catch {
        throw new AppError(
          429,
          "RATE_LIMITED",
          "Too many signup attempts. Please wait and try again."
        );
      }

      const { email, password, name } = req.body as SignupRequest;
      const existing = await options.repo.findByEmail(email);
      if (existing) {
        throw new AppError(
          409,
          "EMAIL_TAKEN",
          "An account with this email already exists"
        );
      }

      const passwordHash = await bcrypt.hash(password, 10);
      let user: User;
      try {
        // Role is always assigned server-side as FAN; any client-sent role is ignored.
        user = await options.repo.createUser({ email, passwordHash, name });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw new AppError(
            409,
            "EMAIL_TAKEN",
            "An account with this email already exists"
          );
        }
        throw err;
      }

      const token = signToken(user, options.jwtSecret, options.jwtExpiresIn);
      res.status(201).json({ token, user });
    }
  );

  router.post(
    "/auth/login",
    validateBody(LoginRequestSchema),
    async (req, res) => {
      const { email, password } = req.body as LoginRequest;
      const ip = req.ip ?? "unknown";
      try {
        await loginIpLimiter.consume(ip);
        await loginLimiter.consume(`${ip}:${email}`);
      } catch {
        throw new AppError(
          429,
          "RATE_LIMITED",
          "Too many login attempts. Please wait and try again."
        );
      }

      const record = await options.repo.findByEmail(email);
      const valid = await bcrypt.compare(
        password,
        record ? record.passwordHash : DUMMY_HASH
      );

      if (!record || !valid) {
        throw new AppError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS_MSG);
      }

      const user: User = {
        id: record.id,
        email: record.email,
        name: record.name,
        role: record.role
      };
      const token = signToken(user, options.jwtSecret, options.jwtExpiresIn);
      res.json({ token, user });
    }
  );

  return router;
}
