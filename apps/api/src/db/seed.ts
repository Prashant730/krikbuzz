import "dotenv/config";
import { DEMO_MATCH_ID, MATCH_CATALOG } from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "./client.js";

export interface SeedEnv {
  ADMIN_EMAIL: string;
  ADMIN_PASSWORD: string;
  ADMIN_NAME?: string;
  MATCH_SEED?: string;
}

export async function seedDatabase(
  db: Pick<PrismaClient, "user" | "match">,
  env: SeedEnv
): Promise<{ adminId: string; matchId: string; matchIds: string[] }> {
  const adminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
  if (!adminEmail || !env.ADMIN_PASSWORD) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required to seed");
  }
  const adminName = env.ADMIN_NAME?.trim() || "Match Admin";
  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);

  const admin = await db.user.upsert({
    where: { email: adminEmail },
    update: { name: adminName, role: "ADMIN" },
    create: {
      email: adminEmail,
      name: adminName,
      passwordHash,
      role: "ADMIN"
    }
  });

  const matchIds: string[] = [];
  for (const def of MATCH_CATALOG) {
    const matchSeed =
      def.id === DEMO_MATCH_ID
        ? env.MATCH_SEED?.trim() || def.defaultSeed
        : def.defaultSeed;
    const match = await db.match.upsert({
      where: { id: def.id },
      update: {},
      create: {
        id: def.id,
        name: def.name,
        teamA: def.teamA.name,
        teamB: def.teamB.name,
        seed: matchSeed,
        status: "live",
        cycle: 1,
        cycleStartSeq: 0,
        lastSeq: 0,
        oversPerInnings: def.oversPerInnings
      }
    });
    matchIds.push(match.id);
  }

  return { adminId: admin.id, matchId: DEMO_MATCH_ID, matchIds };
}

const entryPath = process.argv[1]?.replace(/\\/g, "/") ?? "";
const isMain =
  entryPath.endsWith("src/db/seed.ts") || entryPath.endsWith("dist/db/seed.js");

if (isMain) {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env before seeding.");
    process.exit(1);
  }
  void seedDatabase(prisma, {
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: password,
    ADMIN_NAME: process.env.ADMIN_NAME,
    MATCH_SEED: process.env.MATCH_SEED
  })
    .then(async (res) => {
      console.log(`Seeded admin=${res.adminId} match=${res.matchId}`);
      await prisma.$disconnect();
    })
    .catch(async (err: unknown) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
