import { getKieClient } from "@/lib/kie";
import { settleTask } from "./credits";

export async function refreshImage(
  taskId: string,
  userId: string,
  modelId: string,
) {
  const job = await getKieClient().getJobStatus(taskId);
  if (job.taskId && job.taskId !== taskId) throw new Error("Mismatched job");
  const resultUrls: string[] = [];
  let status: "processing" | "failed" | "success" = "processing";
  if (job.state === "success" && job.resultJson) {
    const result = JSON.parse(job.resultJson);
    const urls = result.resultUrls ?? result.result_urls;
    if (
      Array.isArray(urls) &&
      urls.length &&
      urls.every((url) => typeof url === "string" && url)
    ) {
      resultUrls.push(...urls);
      status = "success";
    }
  } else if (job.state === "fail" || job.state === "failed") {
    status = "failed";
  }
  const creditsRefunded =
    status !== "processing" &&
    (await settleTask({
      taskId,
      expectedUserId: userId,
      resourceType: "image",
      status,
      metadata: { modelId, resultUrls },
    }));
  return {
    taskId,
    type: "image",
    status,
    resultUrls,
    isComplete: status !== "processing",
    creditsRefunded,
  };
}
