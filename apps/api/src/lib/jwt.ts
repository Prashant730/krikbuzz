import type { User, UserRole } from "@krikbuzz/shared";
import jwt, { type SignOptions } from "jsonwebtoken";

export interface JwtClaims {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export function signToken(
  user: User,
  secret: string,
  expiresIn = "7d"
): string {
  const claims: JwtClaims = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  };
  return jwt.sign(claims, secret, {
    algorithm: "HS256",
    expiresIn: expiresIn as SignOptions["expiresIn"]
  });
}

export function verifyToken(token: string, secret: string): User {
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (typeof decoded !== "object" || decoded === null) {
    throw new Error("Invalid token payload");
  }
  const { sub, email, name, role } = decoded as Partial<JwtClaims>;
  if (
    typeof sub !== "string" ||
    typeof email !== "string" ||
    typeof name !== "string" ||
    (role !== "FAN" && role !== "ADMIN")
  ) {
    throw new Error("Incomplete token claims");
  }
  return { id: sub, email, name, role };
}
