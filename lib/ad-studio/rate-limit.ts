import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLogs } from "@/lib/db/schema";
import { getRateLimiter } from "@/lib/upstash";
import { AdError } from "./model";

const limits = {
  "ad-uploads": 30,
  "ad-import": 10,
  "ad-creative": 6,
  "ad-variant": 3,
};

// Installations without Redis still have an authenticated cross-worker limit.
export async function limitStudio(userId: string, action: keyof typeof limits) {
  const maxRequests = limits[action];
  const limiter = getRateLimiter({
    prefix: action,
    maxRequests,
    window: "1 m",
  });
  const allowed = limiter
    ? (await limiter.limit(userId)).success
    : await db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${action + ":" + userId}))`,
        );
        const rows = await tx
          .select({ id: activityLogs.id })
          .from(activityLogs)
          .where(
            and(
              eq(activityLogs.userId, userId),
              eq(activityLogs.action, action),
              sql`${activityLogs.createdAt}>now()-interval '1 minute'`,
            ),
          )
          .limit(maxRequests);
        if (rows.length >= maxRequests) return false;
        await tx.insert(activityLogs).values({ userId, action });
        return true;
      });
  if (!allowed)
    throw new AdError(429, "Too many requests. Try again in a minute.");
}
