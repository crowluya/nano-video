import { createActivityLog } from "@/actions/usage/activity-logs";
import { apiResponse } from "@/lib/api-response";
import {
  checkKieCredits,
  deductKieCredits,
  refundKieCredits,
  type CreditDeductionResult,
} from "@/lib/kie/credits";
import {
  prepareVideo,
  submitImage,
  type VideoInput,
  type ImageInput,
} from "./adapters/kie";
import { recordTask, TaskConflict } from "./task-store";

type Generation =
  | { type: "image"; input: ImageInput }
  | { type: "video"; input: VideoInput };

export async function submitGeneration(
  req: Request,
  userId: string,
  job: Generation,
) {
  const requestId = req.headers.get("Idempotency-Key") ?? undefined;
  if (requestId !== undefined && !/^[\w-]{1,128}$/.test(requestId))
    return apiResponse.badRequest("Invalid request ID");
  const { type, input } = job;
  const { modelId, resolution } = input;
  const options = {
    requestId,
    resolution,
    duration: type === "video" ? input.duration : undefined,
  };
  const details = type === "image" ? { resolution } : {};
  const label = type === "video" ? "Video" : "Image";
  let debit: CreditDeductionResult | undefined;
  let taskId: string | undefined;
  try {
    // Video uploads precede the debit. Image uploads are covered by the submission refund.
    if (type === "video") {
      const balance = await checkKieCredits(type, modelId, options);
      if (!balance.hasCredits)
        return apiResponse.badRequest(
          "Insufficient credits. Required: " + balance.required,
        );
    }
    const submit =
      type === "video" ? await prepareVideo(input) : () => submitImage(input);
    debit = await deductKieCredits(
      type,
      modelId,
      type === "video" ? "Video generation" : "Image generation " + resolution,
      options,
    );
    if (!debit.success || !debit.logId)
      return debit.error === "Duplicate request"
        ? apiResponse.conflict(debit.error)
        : apiResponse.badRequest(
            type === "video" ? "Cannot deduct credits" : "Insufficient credits",
          );
    taskId = await submit();
    if (!taskId) throw new Error("Missing task ID");
    await recordTask({ taskId, userId, creditLogId: debit.logId });
    const metadata = {
      modelId,
      ...details,
      creditsUsed: debit.creditsDeducted,
    };
    await createActivityLog({
      action: `${type}_generation_started`,
      resourceType: type,
      resourceId: taskId,
      metadata,
    }).catch(() => console.error("Failed to log task", taskId));
    return apiResponse.success({
      taskId,
      ...metadata,
      remainingCredits: debit.remainingCredits,
    });
  } catch (error) {
    let creditsRefunded = false;
    // Preserve video reconciliation for upstream jobs already accepted by Kie.
    if (
      debit?.logId &&
      (!taskId || type === "image" || error instanceof TaskConflict)
    ) {
      try {
        const refund = await refundKieCredits(
          debit.creditsDeducted!,
          label + " submission failed",
          debit.logId,
        );
        if (!refund.success) throw new Error(refund.error);
        creditsRefunded = true;
      } catch (error) {
        console.error(
          `CRITICAL ${type} refund failure`,
          { userId, logId: debit.logId },
          error,
        );
      }
    }
    await createActivityLog({
      action: `${type}_generation_failed`,
      resourceType: type,
      metadata: {
        modelId,
        ...details,
        taskId,
        creditLogId: debit?.logId,
        creditsRefunded,
        reason: taskId ? "mapping_failed" : "submission_failed",
      },
    }).catch(() =>
      console.error("Failed to log submission failure", debit?.logId),
    );
    return apiResponse.serverError(
      type === "video"
        ? "Failed to generate video"
        : "Failed to start image generation",
    );
  }
}
