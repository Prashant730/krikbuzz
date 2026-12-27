import type { PrismaClient } from "@prisma/client";
import type { AuthUserRepo } from "../routes/auth.js";

export function createPrismaAuthRepo(
  db: Pick<PrismaClient, "user">
): AuthUserRepo {
  return {
    async findByEmail(email) {
      const row = await db.user.findUnique({ where: { email } });
      if (!row) return null;
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        passwordHash: row.passwordHash
      };
    },
    async findRoleById(userId) {
      const row = await db.user.findUnique({
        where: { id: userId },
        select: { role: true }
      });
      return row?.role ?? null;
    },
    async createUser({ email, passwordHash, name }) {
      const row = await db.user.create({
        data: { email, passwordHash, name, role: "FAN" },
        select: { id: true, email: true, name: true, role: true }
      });
      return row;
    }
  };
}
