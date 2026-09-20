'use server';

import { actionResponse, ActionResult } from '@/lib/action-response';
import { getSession } from '@/lib/auth/server';
import { db } from '@/lib/db';
import { subscriptions as subscriptionsSchema, usage as usageSchema } from '@/lib/db/schema';
import { desc, eq } from 'drizzle-orm';
import { recoverYearlySubscriptionCredits } from '@/lib/payments/yearly-credit-recovery';
import { readBalanceObject, readYearlyDetails, type YearlyAllocationDetails } from '@/lib/payments/yearly-allocation';

export interface UserBenefits {
  activePlanId: string | null;
  subscriptionStatus: string | null; // e.g., 'active', 'trialing', 'past_due', 'canceled', null
  currentPeriodEnd: string | null;
  nextCreditDate: string | null;
  totalAvailableCredits: number;
  subscriptionCreditsBalance: number;
  oneTimeCreditsBalance: number;
  // Add other plan-specific benefits if needed, fetched via planId
}

interface UsageData {
  subscriptionCreditsBalance: number | null;
  oneTimeCreditsBalance: number | null;
  balanceJsonb: unknown;
}

interface SubscriptionData {
  planId: string;
  status: string;
  currentPeriodEnd: string | null;
}

const defaultUserBenefits: UserBenefits = {
  activePlanId: null,
  subscriptionStatus: null,
  currentPeriodEnd: null,
  nextCreditDate: null,
  totalAvailableCredits: 0,
  subscriptionCreditsBalance: 0,
  oneTimeCreditsBalance: 0,
};

function createUserBenefitsFromData(
  usageData: UsageData | null,
  subscription: SubscriptionData | null,
  currentYearlyDetails: YearlyAllocationDetails | null = null
): UserBenefits {
  const subCredits = (usageData?.subscriptionCreditsBalance ?? 0) as number;
  const oneTimeCredits = (usageData?.oneTimeCreditsBalance ?? 0) as number;
  const totalCredits = subCredits + oneTimeCredits;

  const currentPeriodEnd = subscription?.currentPeriodEnd ?? null;
  const nextCreditDate = currentYearlyDetails?.nextCreditDate ?? null;

  let finalStatus = subscription?.status ?? null;
  if (finalStatus && subscription?.currentPeriodEnd && new Date(subscription.currentPeriodEnd) < new Date()) {
    finalStatus = 'inactive_period_ended';
  }

  return {
    activePlanId: (finalStatus === 'active' || finalStatus === 'trialing') ? subscription?.planId ?? null : null,
    subscriptionStatus: finalStatus,
    currentPeriodEnd,
    nextCreditDate,
    totalAvailableCredits: totalCredits,
    subscriptionCreditsBalance: subCredits,
    oneTimeCreditsBalance: oneTimeCredits,
  };
}

async function fetchSubscriptionData(
  userId: string
): Promise<SubscriptionData | null> {
  try {
    const result = await db
      .select({
        planId: subscriptionsSchema.planId,
        status: subscriptionsSchema.status,
        currentPeriodEnd: subscriptionsSchema.currentPeriodEnd,
      })
      .from(subscriptionsSchema)
      .where(eq(subscriptionsSchema.userId, userId))
      .orderBy(desc(subscriptionsSchema.createdAt))
      .limit(1);

    if (result.length > 0) {
      const sub = result[0];
      return {
        ...sub,
        currentPeriodEnd: sub.currentPeriodEnd
          ? new Date(sub.currentPeriodEnd).toISOString()
          : null,
      };
    }

    return null;
  } catch (error) {
    console.error(
      `Unexpected error in fetchSubscriptionData for user ${userId}:`,
      error
    );
    return null;
  }
}

/**
 * Retrieves the user's current benefits
 * Server-side action.
 */
export async function getUserBenefits(userId: string): Promise<UserBenefits> {
  if (!userId) {
    return defaultUserBenefits;
  }

  try {
    const result = await db
      .select({
        subscriptionCreditsBalance: usageSchema.subscriptionCreditsBalance,
        oneTimeCreditsBalance: usageSchema.oneTimeCreditsBalance,
        balanceJsonb: usageSchema.balanceJsonb,
      })
      .from(usageSchema)
      .where(eq(usageSchema.userId, userId));

    let finalUsageData: UsageData | null = result[0] ?? null;
    try {
      finalUsageData = await recoverYearlySubscriptionCredits(userId) ?? finalUsageData;
    } catch (error) {
      // Preserve the actual balance during a transient recovery failure; retry on the next read.
      console.error('Yearly credit recovery failed for user', userId, error);
    }
    const subscription = await fetchSubscriptionData(userId);
    let currentYearlyDetails: YearlyAllocationDetails | null = null;
    try {
      currentYearlyDetails = readYearlyDetails(readBalanceObject(finalUsageData?.balanceJsonb).yearlyAllocationDetails);
    } catch (error) {
      console.error('Invalid credit allocation metadata for user', userId, error);
    }
    return createUserBenefitsFromData(finalUsageData, subscription, currentYearlyDetails);
  } catch (error) {
    console.error(`Unexpected error in getUserBenefits for user ${userId}:`, error);
    return defaultUserBenefits;
  }
}

/**
 * Retrieves the user's current benefits
 * Client-side action.
 */
export async function getClientUserBenefits(): Promise<ActionResult<UserBenefits>> {
  const session = await getSession()
  const user = session?.user;
  if (!user) return actionResponse.unauthorized();

  try {
    const benefits = await getUserBenefits(user.id);
    return actionResponse.success(benefits);
  } catch (error: unknown) {
    console.error("Error fetching user benefits for client:", error);
    return actionResponse.error(
      error instanceof Error ? error.message : "Failed to fetch user benefits."
    );
  }
}
