import type { PrismaClient } from "@prisma/client";
import type { PushSubscription } from "web-push";
import type { PushSubscriptionRepo } from "../push/service.js";

export function createPrismaPushRepo(
  db: Pick<PrismaClient, "pushSubscription">
): PushSubscriptionRepo {
  return {
    async list() {
      const rows = await db.pushSubscription.findMany({
        select: { endpoint: true, p256dh: true, auth: true }
      });
      return rows.map((row) => ({
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth }
      }));
    },

    async upsert(sub: PushSubscription) {
      await db.pushSubscription.upsert({
        where: { endpoint: sub.endpoint },
        update: {
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth
        },
        create: {
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth
        }
      });
    },

    async delete(endpoint: string) {
      await db.pushSubscription.deleteMany({
        where: { endpoint }
      });
    }
  };
}
