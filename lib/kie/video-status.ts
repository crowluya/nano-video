import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { creditLogs, taskCreditMappings } from "@/lib/db/schema";
import { getKieClient } from "./client";
import { settleTask } from "./credits";

export function validSignature(
  id: string,
  headers: Headers,
  key: string,
  now = Date.now(),
) {
  const timestamp = headers.get("X-Webhook-Timestamp") ?? "";
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300
  )
    return false;
  const expected = createHmac("sha256", key)
    .update(id + "." + timestamp)
    .digest("base64");
  const signature = Buffer.from(headers.get("X-Webhook-Signature") ?? "");
  return (
    signature.length === expected.length &&
    timingSafeEqual(signature, Buffer.from(expected))
  );
}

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

export async function refreshVideo(
  taskId: string,
  modelId: string | undefined,
  userId: string,
  mapped: boolean,
) {
  const client = getKieClient();
  let status: "processing" | "success" | "failed" = "processing";
  let resultUrls: string[] = [];
  let failCode, failMsg;
  if (modelId?.startsWith("veo")) {
    const job = await client.getVeo3Status(taskId);
    if (job.successFlag === 1) {
      status = "success";
      if (job.response?.resultUrls?.length)
        resultUrls = job.response.resultUrls;
      else if (job.resultUrls) {
        try {
          const parsed = JSON.parse(job.resultUrls);
          resultUrls = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          resultUrls = [job.resultUrls];
        }
      } else if (job.videoUrl) resultUrls = [job.videoUrl];
    } else if (job.successFlag === 2 || job.successFlag === 3) {
      status = "failed";
      failCode = job.errorCode;
      failMsg = job.errorMessage;
    }
  } else if (modelId === "runway-gen3") {
    const job = await client.getRunwayStatus(taskId);
    if (job.state === "success") {
      status = "success";
      if (job.videoInfo?.videoUrl) resultUrls = [job.videoInfo.videoUrl];
    }
    if (job.state === "fail") status = "failed";
  } else {
    const job = await client.getJobStatus(taskId);
    if (job.taskId && job.taskId !== taskId) throw new Error("Mismatched job");
    if (job.state === "success") {
      const result = JSON.parse(job.resultJson ?? "{}");
      resultUrls = result.resultUrls ?? result.result_urls ?? [];
      status = "success";
    } else if (job.state === "failed" || job.state === "fail") {
      status = "failed";
      failCode = job.failCode;
      failMsg = job.failMsg;
    }
  }
  if (
    status === "success" &&
    (!Array.isArray(resultUrls) ||
      !resultUrls.length ||
      !resultUrls.every(
        (url) => typeof url === "string" && /^https?:\/\//.test(url),
      ))
  )
    throw new Error("Missing video URL");
  const creditsRefunded =
    mapped &&
    status !== "processing" &&
    (await settleTask({
      taskId,
      expectedUserId: userId,
      status,
      metadata: { modelId, resultUrls, failCode, failMsg },
    }));
  return {
    taskId,
    type: "video",
    status,
    resultUrls,
    isComplete: status !== "processing",
    creditsRefunded,
  };
}
