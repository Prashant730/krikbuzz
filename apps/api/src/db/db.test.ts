import { readFileSync } from "node:fs";
import path from "node:path";
import { MATCH_CATALOG } from "@krikbuzz/shared";
import { PGlite } from "@electric-sql/pglite";
import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getCycleCutoff, pruneOldCycles } from "./maintenance.js";
import { seedDatabase } from "./seed.js";

const migrationPaths = [
  path.resolve(import.meta.dirname, "../../prisma/migrations/0001_init/migration.sql"),
  path.resolve(
    import.meta.dirname,
    "../../prisma/migrations/0002_push_subscriptions/migration.sql"
  )
];

let pg: PGlite;

beforeEach(async () => {
  pg = new PGlite();
  for (const migrationPath of migrationPaths) {
    const rawSql = readFileSync(migrationPath, "utf8");
    await pg.exec(rawSql);
  }
});

afterEach(async () => {
  await pg.close();
});

describe("Database schema constraints (real PostgreSQL via PGlite)", () => {
  it("rejects duplicate User.email", async () => {
    await pg.query(
      `INSERT INTO "User" ("id", "email", "passwordHash", "name") VALUES ($1, $2, $3, $4)`,
      ["u1", "fan@example.com", "hash1", "Fan One"]
    );

    await expect(
      pg.query(
        `INSERT INTO "User" ("id", "email", "passwordHash", "name") VALUES ($1, $2, $3, $4)`,
        ["u2", "fan@example.com", "hash2", "Fan Two"]
      )
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("rejects duplicate Ball (matchId, seq)", async () => {
    await pg.query(
      `INSERT INTO "Match" ("id", "name", "teamA", "teamB", "seed", "updatedAt") VALUES ($1, $2, $3, $4, $5, NOW())`,
      ["m1", "Demo", "A", "B", "seed-1"]
    );
    await pg.query(
      `INSERT INTO "Ball" ("id", "matchId", "seq", "cycle", "innings", "over", "ball", "isLegal", "striker", "nonStriker", "bowler", "runsBat")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      ["b1", "m1", 1, 1, 1, 1, 1, true, "S1", "S2", "B1", 0]
    );

    await expect(
      pg.query(
        `INSERT INTO "Ball" ("id", "matchId", "seq", "cycle", "innings", "over", "ball", "isLegal", "striker", "nonStriker", "bowler", "runsBat")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        ["b2", "m1", 1, 1, 1, 1, 1, true, "S1", "S2", "B1", 4]
      )
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("rejects duplicate Prediction (userId, matchId, cycle, innings, over)", async () => {
    await pg.query(
      `INSERT INTO "User" ("id", "email", "passwordHash", "name") VALUES ($1, $2, $3, $4)`,
      ["u1", "fan@example.com", "hash", "Fan"]
    );
    await pg.query(
      `INSERT INTO "Match" ("id", "name", "teamA", "teamB", "seed", "updatedAt") VALUES ($1, $2, $3, $4, $5, NOW())`,
      ["m1", "Demo", "A", "B", "seed-1"]
    );
    await pg.query(
      `INSERT INTO "Prediction" ("id", "userId", "matchId", "cycle", "innings", "over", "bucket")
       VALUES ($1, $2, $3, $4, $5, $6, '0-5')`,
      ["p1", "u1", "m1", 1, 1, 2]
    );

    await expect(
      pg.query(
        `INSERT INTO "Prediction" ("id", "userId", "matchId", "cycle", "innings", "over", "bucket")
         VALUES ($1, $2, $3, $4, $5, $6, '6-10')`,
        ["p2", "u1", "m1", 1, 1, 2]
      )
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("rejects duplicate PushSubscription.endpoint", async () => {
    await pg.query(
      `INSERT INTO "PushSubscription" ("id", "endpoint", "p256dh", "auth")
       VALUES ($1, $2, $3, $4)`,
      ["ps1", "https://fcm.googleapis.com/fcm/send/abc", "p256dh-key", "auth-key"]
    );

    await expect(
      pg.query(
        `INSERT INTO "PushSubscription" ("id", "endpoint", "p256dh", "auth")
         VALUES ($1, $2, $3, $4)`,
        ["ps2", "https://fcm.googleapis.com/fcm/send/abc", "p256dh-key-2", "auth-key-2"]
      )
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("seedDatabase and 50-cycle retention", () => {
  it("runs seed twice safely without creating duplicates", async () => {
    const users = new Map<string, { id: string; email: string; name: string; role: string }>();
    const matches = new Map<string, { id: string; name: string }>();

    const fakeDb = {
      user: {
        upsert: ({
          where,
          update,
          create
        }: {
          where: { email: string };
          update: { name: string; role: string };
          create: { email: string; name: string; passwordHash: string; role: string };
        }) => {
          const existing = users.get(where.email);
          if (existing) {
            const next = { ...existing, ...update };
            users.set(where.email, next);
            return Promise.resolve(next);
          }
          const created = { id: `user-${users.size + 1}`, ...create };
          users.set(where.email, created);
          return Promise.resolve(created);
        }
      },
      match: {
        upsert: ({
          where,
          create
        }: {
          where: { id: string };
          update: Record<string, never>;
          create: { id: string; name: string };
        }) => {
          const existing = matches.get(where.id);
          if (existing) return Promise.resolve(existing);
          matches.set(where.id, create);
          return Promise.resolve(create);
        }
      }
    } as unknown as Pick<PrismaClient, "user" | "match">;

    const env = {
      ADMIN_EMAIL: "Admin@Krikbuzz.local",
      ADMIN_PASSWORD: "admin-secret-password",
      ADMIN_NAME: "Admin User",
      MATCH_SEED: "seed-abc"
    };

    const first = await seedDatabase(fakeDb, env);
    const second = await seedDatabase(fakeDb, env);

    expect(first).toEqual(second);
    expect(users.size).toBe(1);
    expect(matches.size).toBe(MATCH_CATALOG.length);
  });

  it("prunes cycles older than the last 50 while keeping recent cycles", async () => {
    expect(getCycleCutoff(50)).toBe(1);
    expect(getCycleCutoff(51)).toBe(2);
    expect(getCycleCutoff(60)).toBe(11);

    const calls: Array<{ table: string; lt: number }> = [];
    const fakeDb = {
      ball: {
        deleteMany: ({ where }: { where: { cycle: { lt: number } } }) => {
          calls.push({ table: "ball", lt: where.cycle.lt });
          return Promise.resolve({ count: 120 });
        }
      },
      commentary: {
        deleteMany: ({ where }: { where: { cycle: { lt: number } } }) => {
          calls.push({ table: "commentary", lt: where.cycle.lt });
          return Promise.resolve({ count: 120 });
        }
      },
      summary: {
        deleteMany: ({ where }: { where: { cycle: { lt: number } } }) => {
          calls.push({ table: "summary", lt: where.cycle.lt });
          return Promise.resolve({ count: 2 });
        }
      }
    } as unknown as Pick<PrismaClient, "ball" | "commentary" | "summary">;

    const res = await pruneOldCycles(fakeDb, "demo", 55);
    expect(res).toEqual({
      ballsDeleted: 120,
      commentariesDeleted: 120,
      summariesDeleted: 2
    });
    expect(calls).toEqual([
      { table: "ball", lt: 6 },
      { table: "commentary", lt: 6 },
      { table: "summary", lt: 6 }
    ]);

    const noop = await pruneOldCycles(fakeDb, "demo", 50);
    expect(noop).toEqual({
      ballsDeleted: 0,
      commentariesDeleted: 0,
      summariesDeleted: 0
    });
  });
});
