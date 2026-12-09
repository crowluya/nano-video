/**
 * Kie.ai Credit Deduction Helper
 * 
 * Server-side helper for deducting credits when using kie.ai features.
 */

import { calculateVideoCredits } from '@/config/credits';
import { getKieImageModel, getKieMusicModel } from '@/config/models';
import { getSession } from '@/lib/auth/server';
import { db } from '@/lib/db';
import {
  creditLogs as creditLogsSchema,
  usage as usageSchema,
} from '@/lib/db/schema';
import { and, eq, like } from 'drizzle-orm';

export interface CreditDeductionResult {
  success: boolean;
  error?: string;
  creditsDeducted?: number;
  remainingCredits?: number;
  logId?: string;
}

export interface CreditRefundResult {
  success: boolean;
  error?: string;
  creditsRefunded?: number;
  remainingCredits?: number;
}

/**
 * Deducts credits for a kie.ai operation
 */
export async function deductKieCredits(
  type: 'image' | 'video' | 'music',
  modelId: string,
  notes: string,
  options?: {
    size?: 'Standard' | 'High';
    duration?: '10' | '15';
  }
): Promise<CreditDeductionResult> {
  const session = await getSession();
  const user = session?.user;

  if (!user) {
    return { success: false, error: 'Unauthorized' };
  }

  // Get credits required for this model
  let creditsRequired = 0;

  if (type === 'image') {
    const model = getKieImageModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 10;
  } else if (type === 'video') {
    // Use dynamic calculation for video credits
    creditsRequired = calculateVideoCredits(modelId, options?.size, options?.duration);
  } else if (type === 'music') {
    const model = getKieMusicModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 20;
  }

  try {
    let remainingCredits = 0;
    let logId: string | undefined;

    await db.transaction(async (tx) => {
      // Lock the user's usage row
      const usageResults = await tx.select({
        oneTimeCreditsBalance: usageSchema.oneTimeCreditsBalance,
        subscriptionCreditsBalance: usageSchema.subscriptionCreditsBalance,
      })
        .from(usageSchema)
        .where(eq(usageSchema.userId, user.id))
        .for('update');

      const usage = usageResults[0];

      if (!usage) {
        throw new Error('INSUFFICIENT_CREDITS');
      }

      const totalCredits = usage.oneTimeCreditsBalance + usage.subscriptionCreditsBalance;
      if (totalCredits < creditsRequired) {
        throw new Error('INSUFFICIENT_CREDITS');
      }

      // Deduct from subscription credits first, then one-time
      const deductedFromSub = Math.min(usage.subscriptionCreditsBalance, creditsRequired);
      const deductedFromOneTime = creditsRequired - deductedFromSub;

      const newSubBalance = usage.subscriptionCreditsBalance - deductedFromSub;
      const newOneTimeBalance = usage.oneTimeCreditsBalance - deductedFromOneTime;

      remainingCredits = newSubBalance + newOneTimeBalance;

      await tx.update(usageSchema)
        .set({
          subscriptionCreditsBalance: newSubBalance,
          oneTimeCreditsBalance: newOneTimeBalance,
        })
        .where(eq(usageSchema.userId, user.id));

      const logResult = await tx.insert(creditLogsSchema)
        .values({
          userId: user.id,
          amount: -creditsRequired,
          oneTimeBalanceAfter: newOneTimeBalance,
          subscriptionBalanceAfter: newSubBalance,
          type: 'feature_usage',
          notes: `[${type}] ${notes}`,
        })
        .returning({ id: creditLogsSchema.id });

      logId = logResult[0]?.id;
    });

    return {
      success: true,
      creditsDeducted: creditsRequired,
      remainingCredits,
      logId,
    };

  } catch (e: unknown) {
    const error = e instanceof Error ? e : new Error(String(e));
    if (error.message === 'INSUFFICIENT_CREDITS') {
      return { success: false, error: 'Insufficient credits' };
    }
    console.error('Error deducting credits:', error);
    return { success: false, error: error.message || 'Failed to deduct credits' };
  }
}

/**
 * Check if user has enough credits for an operation
 */
export async function checkKieCredits(
  type: 'image' | 'video' | 'music',
  modelId: string,
  options?: {
    size?: 'Standard' | 'High';
    duration?: '10' | '15';
  }
): Promise<{ hasCredits: boolean; required: number; available: number }> {
  const session = await getSession();
  const user = session?.user;

  if (!user) {
    return { hasCredits: false, required: 0, available: 0 };
  }

  // Get credits required for this model
  let creditsRequired = 0;

  if (type === 'image') {
    const model = getKieImageModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 10;
  } else if (type === 'video') {
    // Use dynamic calculation for video credits
    creditsRequired = calculateVideoCredits(modelId, options?.size, options?.duration);
  } else if (type === 'music') {
    const model = getKieMusicModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 20;
  }

  try {
    const usageResults = await db.select({
      oneTimeCreditsBalance: usageSchema.oneTimeCreditsBalance,
      subscriptionCreditsBalance: usageSchema.subscriptionCreditsBalance,
    })
      .from(usageSchema)
      .where(eq(usageSchema.userId, user.id));

    const usage = usageResults[0];
    const available = usage
      ? usage.oneTimeCreditsBalance + usage.subscriptionCreditsBalance
      : 0;

    return {
      hasCredits: available >= creditsRequired,
      required: creditsRequired,
      available,
    };
  } catch (e) {
    console.error('Error checking credits:', e);
    return { hasCredits: false, required: creditsRequired, available: 0 };
  }
}

/**
 * Refunds credits for a failed kie.ai operation
 * Priority: Refund to subscription credits first, then one-time credits (opposite of deduction)
 */
export async function refundKieCredits(
  amount: number,
  notes: string,
  originalLogId?: string
): Promise<CreditRefundResult> {
  const session = await getSession();
  const user = session?.user;

  if (!user) {
    return { success: false, error: 'Unauthorized' };
  }

  if (amount <= 0) {
    return { success: false, error: 'Invalid refund amount' };
  }

  try {
    const originalLogNote = originalLogId ? `(Original log: ${originalLogId})` : undefined;

    return await db.transaction(async (tx) => {
      // Lock the user's usage row
      const usageResults = await tx.select({
        oneTimeCreditsBalance: usageSchema.oneTimeCreditsBalance,
        subscriptionCreditsBalance: usageSchema.subscriptionCreditsBalance,
      })
        .from(usageSchema)
        .where(eq(usageSchema.userId, user.id))
        .for('update');

      const usage = usageResults[0];

      if (!usage) {
        throw new Error('USER_NOT_FOUND');
      }

      // Polls for the same task can finish concurrently. Check after locking the balance.
      if (originalLogNote) {
        const [existingRefund] = await tx
          .select({ id: creditLogsSchema.id })
          .from(creditLogsSchema)
          .where(and(
            eq(creditLogsSchema.userId, user.id),
            eq(creditLogsSchema.type, 'refund_failed_generation'),
            like(creditLogsSchema.notes, `%${originalLogNote}`)
          ))
          .limit(1);

        if (existingRefund) {
          return {
            success: true,
            creditsRefunded: 0,
            remainingCredits: usage.oneTimeCreditsBalance + usage.subscriptionCreditsBalance,
          };
        }
      }

      // Refund priority: First to subscription, then to one-time (opposite of deduction)
      // This means we need to track how much was deducted from each type
      // For simplicity, we'll refund proportionally or to subscription first
      // In a more sophisticated system, we'd track the original deduction breakdown

      // For now, refund to subscription credits first (up to the amount)
      // If there's remaining, refund to one-time
      const refundToSub = Math.min(amount, amount); // Can be adjusted based on original deduction
      const refundToOneTime = amount - refundToSub;

      const newSubBalance = usage.subscriptionCreditsBalance + refundToSub;
      const newOneTimeBalance = usage.oneTimeCreditsBalance + refundToOneTime;

      const remainingCredits = newSubBalance + newOneTimeBalance;

      await tx.update(usageSchema)
        .set({
          subscriptionCreditsBalance: newSubBalance,
          oneTimeCreditsBalance: newOneTimeBalance,
        })
        .where(eq(usageSchema.userId, user.id));

      await tx.insert(creditLogsSchema)
        .values({
          userId: user.id,
          amount: amount,
          oneTimeBalanceAfter: newOneTimeBalance,
          subscriptionBalanceAfter: newSubBalance,
          type: 'refund_failed_generation',
          notes: originalLogNote ? `${notes} ${originalLogNote}` : notes,
        });

      return {
        success: true,
        creditsRefunded: amount,
        remainingCredits,
      };
    });

  } catch (e: unknown) {
    const error = e instanceof Error ? e : new Error(String(e));
    console.error('Error refunding credits:', error);
    return { success: false, error: error.message || 'Failed to refund credits' };
  }
}

