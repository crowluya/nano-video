/**
 * Kie.ai Credit Deduction Helper
 *
 * Server-side helper for deducting credits when using kie.ai features.
 */

import { calculateVideoCredits } from "@/config/credits";
import { getKieImageModel, getKieMusicModel } from "@/config/models";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import {
  taskCreditMappings,
  activityLogs,
  creditLogs as creditLogsSchema,
  usage as usageSchema,
} from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";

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
  type: "image" | "video" | "music",
  modelId: string,
  notes: string,
  options?: {
    size?: "Standard" | "High";
    duration?: string;
    resolution?: string;
    requestId?: string;
  },
): Promise<CreditDeductionResult> {
  const session = await getSession();
  const user = session?.user;

  if (!user) {
    return { success: false, error: "Unauthorized" };
  }

  // Get credits required for this model
  let creditsRequired = 0;

  if (type === "image") {
    const model = getKieImageModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 10;
  } else if (type === "video") {
    // Use dynamic calculation for video credits
    creditsRequired = calculateVideoCredits(
      modelId,
      options?.resolution ?? options?.size,
      options?.duration,
    );
  } else if (type === "music") {
    const model = getKieMusicModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 20;
  }

  try {
    let remainingCredits = 0;
    let logId: string | undefined;

    await db.transaction(async (tx) => {
      // Lock the user's usage row
      const usageResults = await tx
        .select({
          oneTimeCreditsBalance: usageSchema.oneTimeCreditsBalance,
          subscriptionCreditsBalance: usageSchema.subscriptionCreditsBalance,
        })
        .from(usageSchema)
        .where(eq(usageSchema.userId, user.id))
        .for("update");

      const usage = usageResults[0];

      if (!usage) {
        throw new Error("INSUFFICIENT_CREDITS");
      }

      // Serialize duplicate submissions on the same balance lock as the debit.
      if (options?.requestId) {
        const [duplicate] = await tx
          .select({ id: creditLogsSchema.id })
          .from(creditLogsSchema)
          .where(
            and(
              eq(creditLogsSchema.userId, user.id),
              eq(creditLogsSchema.type, "feature_usage"),
              sql`${creditLogsSchema.createdAt} >= now() - interval '5 minutes'`,
              sql`starts_with(${creditLogsSchema.notes}, ${"[video] [request:" + options.requestId + "]"})`,
            ),
          )
          .limit(1);
        if (duplicate) throw new Error("Duplicate request");
      }
      const totalCredits =
        usage.oneTimeCreditsBalance + usage.subscriptionCreditsBalance;
      if (totalCredits < creditsRequired) {
        throw new Error("INSUFFICIENT_CREDITS");
      }

      // Deduct from subscription credits first, then one-time
      const deductedFromSub = Math.min(
        usage.subscriptionCreditsBalance,
        creditsRequired,
      );
      const deductedFromOneTime = creditsRequired - deductedFromSub;

      const newSubBalance = usage.subscriptionCreditsBalance - deductedFromSub;
      const newOneTimeBalance =
        usage.oneTimeCreditsBalance - deductedFromOneTime;

      remainingCredits = newSubBalance + newOneTimeBalance;

      await tx
        .update(usageSchema)
        .set({
          subscriptionCreditsBalance: newSubBalance,
          oneTimeCreditsBalance: newOneTimeBalance,
        })
        .where(eq(usageSchema.userId, user.id));

      const logResult = await tx
        .insert(creditLogsSchema)
        .values({
          userId: user.id,
          amount: -creditsRequired,
          oneTimeBalanceAfter: newOneTimeBalance,
          subscriptionBalanceAfter: newSubBalance,
          type: "feature_usage",
          notes: `[${type}] [request:${options?.requestId ?? ""}] [model:${modelId}] [bucket:sub=${deductedFromSub},oneTime=${deductedFromOneTime}] ${notes}`,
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
    if (error.message === "Duplicate request")
      return { success: false, error: error.message };
    if (error.message === "INSUFFICIENT_CREDITS") {
      return { success: false, error: "Insufficient credits" };
    }
    console.error("Error deducting credits:", error);
    return {
      success: false,
      error: error.message || "Failed to deduct credits",
    };
  }
}

/**
 * Check if user has enough credits for an operation
 */
export async function checkKieCredits(
  type: "image" | "video" | "music",
  modelId: string,
  options?: {
    size?: "Standard" | "High";
    duration?: string;
    resolution?: string;
    requestId?: string;
  },
): Promise<{ hasCredits: boolean; required: number; available: number }> {
  const session = await getSession();
  const user = session?.user;

  if (!user) {
    return { hasCredits: false, required: 0, available: 0 };
  }

  // Get credits required for this model
  let creditsRequired = 0;

  if (type === "image") {
    const model = getKieImageModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 10;
  } else if (type === "video") {
    // Use dynamic calculation for video credits
    creditsRequired = calculateVideoCredits(
      modelId,
      options?.resolution ?? options?.size,
      options?.duration,
    );
  } else if (type === "music") {
    const model = getKieMusicModel(modelId);
    creditsRequired = model?.creditsPerGeneration || 20;
  }

  try {
    const usageResults = await db
      .select({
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
    console.error("Error checking credits:", e);
    return { hasCredits: false, required: creditsRequired, available: 0 };
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function restore(
  tx: Tx,
  userId: string,
  id: string,
  reason: string,
  expected?: number,
) {
  const [balance] = await tx
    .select()
    .from(usageSchema)
    .where(eq(usageSchema.userId, userId))
    .for("update");
  const [log] = await tx
    .select()
    .from(creditLogsSchema)
    .where(
      and(
        eq(creditLogsSchema.id, id),
        eq(creditLogsSchema.userId, userId),
        eq(creditLogsSchema.type, "feature_usage"),
      ),
    );
  if (
    !balance ||
    !log ||
    log.amount >= 0 ||
    (expected !== undefined && expected !== -log.amount)
  )
    throw new Error("Invalid original debit");
  const suffix = "(Original log: " + id + ")";
  const [prior] = await tx
    .select({ id: creditLogsSchema.id })
    .from(creditLogsSchema)
    .where(
      and(
        eq(creditLogsSchema.userId, userId),
        eq(creditLogsSchema.type, "refund_failed_generation"),
        sql`right(${creditLogsSchema.notes}, ${suffix.length}) = ${suffix}`,
      ),
    )
    .limit(1);
  if (prior) return 0;
  const amount = -log.amount;
  const split = log.notes?.match(
    /^\[\w+\] \[request:[^\]]*\] \[model:[^\]]+\] \[bucket:sub=(\d+),oneTime=(\d+)\]/,
  );
  // Pre-migration debits have no split. Preserve their previous subscription refund policy.
  const sub = split ? Number(split[1]) : amount;
  const once = split ? Number(split[2]) : 0;
  if (sub + once !== amount) throw new Error("Inconsistent debit breakdown");
  const subscriptionCreditsBalance = balance.subscriptionCreditsBalance + sub;
  const oneTimeCreditsBalance = balance.oneTimeCreditsBalance + once;
  await tx
    .update(usageSchema)
    .set({ subscriptionCreditsBalance, oneTimeCreditsBalance })
    .where(eq(usageSchema.userId, userId));
  await tx.insert(creditLogsSchema).values({
    userId,
    amount,
    subscriptionBalanceAfter: subscriptionCreditsBalance,
    oneTimeBalanceAfter: oneTimeCreditsBalance,
    type: "refund_failed_generation",
    notes: reason + " " + suffix,
  });
  return amount;
}

export async function refundKieCredits(
  amount: number,
  notes: string,
  originalLogId?: string,
): Promise<CreditRefundResult> {
  const userId = (await getSession())?.user.id;
  if (!userId || !originalLogId)
    return { success: false, error: "Missing debit or session" };
  const creditsRefunded = await db.transaction((tx) =>
    restore(tx, userId, originalLogId, notes, amount),
  );
  return { success: true, creditsRefunded };
}

export async function settleTask({
  taskId,
  expectedUserId,
  status,
  metadata,
  resourceType = "video",
}: {
  taskId: string;
  expectedUserId?: string;
  status: "failed" | "success";
  metadata: Record<string, unknown>;
  resourceType?: "video" | "image";
}) {
  return db.transaction(async (tx) => {
    const [mapping] = await tx
      .select()
      .from(taskCreditMappings)
      .where(eq(taskCreditMappings.taskId, taskId))
      .for("update");
    if (!mapping) return false;
    const { userId } = mapping;
    if (expectedUserId && userId !== expectedUserId)
      throw new Error("Task owner mismatch");
    const [final] = await tx
      .select({ action: activityLogs.action })
      .from(activityLogs)
      .where(
        and(
          eq(activityLogs.userId, userId),
          eq(activityLogs.resourceId, taskId),
          eq(activityLogs.action, resourceType + "_generation_succeeded"),
        ),
      )
      .limit(1);
    if (mapping.refunded || final) return mapping.refunded;
    const failed = status === "failed";
    const creditsRefunded = failed
      ? await restore(tx, userId, mapping.creditLogId, "Failed task " + taskId)
      : 0;
    if (failed)
      await tx
        .update(taskCreditMappings)
        .set({ refunded: true })
        .where(eq(taskCreditMappings.id, mapping.id));
    await tx.insert(activityLogs).values({
      userId,
      resourceId: taskId,
      resourceType,
      action: resourceType + "_generation_" + (failed ? "failed" : "succeeded"),
      metadata: { ...metadata, taskId, creditsRefunded },
    });
    return failed;
  });
}
