import { creditLogs, orders } from "@/lib/db/schema";
import type { db } from "@/lib/db";
import { and, eq } from "drizzle-orm";

type CreditTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type GrantType = "one_time_purchase" | "subscription_grant";

/** Keep the order lock until the balance update and its credit log commit together. */
export async function canGrantOrderCredits(
  tx: CreditTransaction,
  orderId: string,
  userId: string,
  planId: string,
  type: GrantType,
): Promise<boolean> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .for("update");
  if (!order || order.userId !== userId || order.planId !== planId) {
    throw new Error(
      `Credit grant order does not match user or plan: ${orderId}`,
    );
  }
  // A late callback must never reinstate refunded or otherwise unsuccessful orders.
  if (order.status !== "succeeded") return false;
  const [granted] = await tx
    .select({ id: creditLogs.id })
    .from(creditLogs)
    .where(
      and(eq(creditLogs.relatedOrderId, orderId), eq(creditLogs.type, type)),
    )
    .limit(1);
  return !granted;
}
