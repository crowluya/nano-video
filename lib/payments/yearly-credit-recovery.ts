import { db } from "@/lib/db";
import {
  creditLogs,
  orders,
  pricingPlans,
  subscriptions,
  usage,
} from "@/lib/db/schema";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { isYearlyInterval, SUBSCRIPTION_ORDER_TYPES } from "./provider-utils";
import {
  advanceYearlyDetails,
  readBalanceObject,
  readYearlyDetails,
  recoverYearlyDetails,
} from "./yearly-allocation";

/** Recover paid annual credits on demand. All grants and cursor updates commit together. */
export async function recoverYearlySubscriptionCredits(
  userId: string,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    // Do not resurrect an older annual subscription after a newer plan replaced it.
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);
    if (
      !subscription ||
      !["active", "scheduled_cancel"].includes(subscription.status) ||
      !subscription.currentPeriodStart ||
      !subscription.currentPeriodEnd ||
      subscription.currentPeriodStart > now ||
      subscription.currentPeriodEnd <= now
    )
      return null;

    const [plan] = await tx
      .select()
      .from(pricingPlans)
      .where(eq(pricingPlans.id, subscription.planId));
    if (!plan || !isYearlyInterval(plan.recurringInterval)) return null;

    const [snapshot] = await tx
      .select({ balance: usage.balanceJsonb })
      .from(usage)
      .where(eq(usage.userId, userId));
    const savedDetails = readYearlyDetails(
      readBalanceObject(snapshot?.balance).yearlyAllocationDetails,
    );
    const savedCursorInPeriod =
      savedDetails &&
      (savedDetails.remainingMonths > 0 ||
        new Date(savedDetails.nextCreditDate) >
          subscription.currentPeriodStart) &&
      new Date(savedDetails.nextCreditDate) >=
        subscription.currentPeriodStart &&
      new Date(savedDetails.nextCreditDate) <= subscription.currentPeriodEnd;
    // Legacy manual orders can have a synthetic subscription ID. Only follow such an
    // order when the existing annual cursor explicitly links it; do not guess ownership.
    const linkedOrder =
      savedCursorInPeriod && savedDetails.relatedOrderId
        ? eq(orders.id, savedDetails.relatedOrderId)
        : undefined;
    // Otherwise require a paid invoice in THIS annual cycle, never an older renewal.
    const [order] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.userId, userId),
          eq(orders.provider, subscription.provider),
          eq(orders.status, "succeeded"),
          inArray(orders.orderType, [...SUBSCRIPTION_ORDER_TYPES]),
          or(
            linkedOrder,
            and(
              eq(orders.subscriptionId, subscription.subscriptionId),
              eq(orders.planId, subscription.planId),
              gte(orders.createdAt, subscription.currentPeriodStart),
              lt(orders.createdAt, subscription.currentPeriodEnd),
            ),
          ),
        ),
      )
      .orderBy(
        linkedOrder ? desc(sql`${linkedOrder}`) : desc(orders.createdAt),
        desc(orders.createdAt),
      )
      .limit(1)
      .for("update");
    if (!order) return null;

    // Same lock order as the annual webhook: order first, then usage.
    await tx
      .insert(usage)
      .values({ userId })
      .onConflictDoNothing({ target: usage.userId });
    const [current] = await tx
      .select()
      .from(usage)
      .where(eq(usage.userId, userId))
      .for("update");
    if (!current) throw new Error("Could not lock credit balance");

    const logs = await tx
      .select()
      .from(creditLogs)
      .where(
        and(
          eq(creditLogs.userId, userId),
          eq(creditLogs.relatedOrderId, order.id),
        ),
      );
    if (logs.some((log) => log.type.includes("revoke"))) return current;
    const grants = logs.filter(
      (log) => log.type === "subscription_grant" && log.amount > 0,
    );
    const balance = readBalanceObject(current.balanceJsonb);
    let details = readYearlyDetails(balance.yearlyAllocationDetails);
    const cursorInPeriod =
      details &&
      new Date(details.nextCreditDate) >= subscription.currentPeriodStart &&
      new Date(details.nextCreditDate) <= subscription.currentPeriodEnd;
    if (!details || !cursorInPeriod || details.relatedOrderId !== order.id) {
      // Plan-change invoices have their own proration handling; never invent an initial grant.
      if (
        order.subscriptionId !== subscription.subscriptionId ||
        order.planId !== subscription.planId ||
        readBalanceObject(order.metadata).billingReason ===
          "subscription_update"
      )
        return current;
      const benefits = readBalanceObject(plan.benefitsJsonb);
      details = recoverYearlyDetails({
        start: subscription.currentPeriodStart,
        monthlyCredits: Number(benefits.monthlyCredits),
        totalMonths: Number(benefits.totalMonths ?? 12),
        orderId: order.id,
        grants,
      });
    }

    let subscriptionBalance = current.subscriptionCreditsBalance;
    // At most twelve iterations. Old months reset the balance; they do not accumulate.
    for (
      let attempt = 0;
      attempt < 12 && details.remainingMonths > 0;
      attempt++
    ) {
      const allocationDate = new Date(details.nextCreditDate);
      if (
        allocationDate > now ||
        allocationDate >= subscription.currentPeriodEnd
      )
        break;
      if (
        allocationDate < subscription.currentPeriodStart &&
        details.remainingMonths === 12
      ) {
        throw new Error("Allocation predates subscription");
      }
      const month = allocationDate.toISOString().slice(0, 7);
      const isInitial =
        allocationDate.getTime() === subscription.currentPeriodStart.getTime();
      const alreadyGranted =
        details.lastAllocatedMonth === month ||
        (isInitial
          ? grants.length > 0
          : grants.some(
              (log) =>
                log.notes === "Yearly subscription monthly credits allocated" &&
                log.createdAt.toISOString().slice(0, 7) === month,
            ));
      if (!alreadyGranted) {
        subscriptionBalance = details.monthlyCredits;
        await tx.insert(creditLogs).values({
          userId,
          amount: details.monthlyCredits,
          oneTimeBalanceAfter: current.oneTimeCreditsBalance,
          subscriptionBalanceAfter: subscriptionBalance,
          type: "subscription_grant",
          relatedOrderId: order.id,
          notes: isInitial
            ? "Yearly plan initial credits granted (on-demand recovery)"
            : "Yearly subscription monthly credits allocated",
          createdAt: allocationDate,
        });
      }
      details = advanceYearlyDetails(details, subscription.currentPeriodStart);
    }
    const newBalance = { ...balance, yearlyAllocationDetails: details };
    if (
      subscriptionBalance === current.subscriptionCreditsBalance &&
      JSON.stringify(newBalance) === JSON.stringify(current.balanceJsonb)
    )
      return current;
    const [updated] = await tx
      .update(usage)
      .set({
        balanceJsonb: newBalance,
        subscriptionCreditsBalance: subscriptionBalance,
      })
      .where(eq(usage.userId, userId))
      .returning();
    return updated;
  });
}
