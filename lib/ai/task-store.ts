import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { creditLogs, taskCreditMappings } from "@/lib/db/schema";
export async function taskOwner(taskId: string) {
  const [record] = await db
    .select({ userId: taskCreditMappings.userId, notes: creditLogs.notes })
    .from(taskCreditMappings)
    .innerJoin(creditLogs, eq(creditLogs.id, taskCreditMappings.creditLogId))
    .where(eq(taskCreditMappings.taskId, taskId));
  if (!record) return;
  return {
    userId: record.userId,
    type: record.notes?.match(/^\[(\w+)\]/)?.[1],
    model: record.notes?.match(
      /^\[\w+\] \[request:[^\]]*\] \[model:([^\]]+)\]/,
    )?.[1],
  };
}

export class TaskConflict extends Error {}

export async function recordTask(
  mapping: Pick<
    typeof taskCreditMappings.$inferInsert,
    "taskId" | "creditLogId" | "userId"
  >,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      const [created] = await db
        .insert(taskCreditMappings)
        .values(mapping)
        .onConflictDoNothing({ target: taskCreditMappings.taskId })
        .returning({ id: taskCreditMappings.id });
      if (created) return;
      // A previous insert may have committed before the connection dropped.
      const [existing] = await db
        .select({
          userId: taskCreditMappings.userId,
          creditLogId: taskCreditMappings.creditLogId,
        })
        .from(taskCreditMappings)
        .where(eq(taskCreditMappings.taskId, mapping.taskId));
      if (
        existing?.userId === mapping.userId &&
        existing.creditLogId === mapping.creditLogId
      )
        return;
      throw new TaskConflict("Conflicting task mapping");
    } catch (error) {
      if (error instanceof TaskConflict) throw error;
      if (attempt === 3) {
        console.error("CRITICAL task mapping failure", mapping);
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
}
