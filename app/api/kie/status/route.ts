import { IMAGE_MODEL_ID } from "@/config/image";
import { refreshImage } from "@/lib/kie/image-status";
/**
 * Kie.ai Task Status API Route
 * 
 * GET /api/kie/status?taskId=xxx&type=image|video|music
 * - Checks the status of a generation task
 * - Returns current status and result URLs if completed
 */

import { createActivityLog } from "@/actions/usage/activity-logs";
import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { activityLogs as activityLogsSchema,  } from "@/lib/db/schema";
import { getKieClient, KieUpstreamError } from "@/lib/kie";
import { taskOwner } from "@/lib/ai/task-store";
import { refreshVideo } from "@/lib/kie/video-status";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const querySchema = z.object({
  taskId: z.string().min(1).max(256).regex(/^[a-zA-Z0-9_-]+$/),
  type: z.enum(["image", "video", "music"]),
  modelId: z.string().optional(),
});

type FailureReason =
  | 'invalid_input'
  | 'insufficient_credits'
  | 'upload_failed'
  | 'upstream_failed'
  | 'timeout'
  | 'unknown';

function classifyFailureReason(params: {
  error?: unknown;
  upstreamErrorMessage?: string | null;
  upstreamErrorCode?: string | null;
}): { reason: FailureReason; errorMessageInternal?: string; errorCodeInternal?: string | null; httpStatus?: number; rawBody?: string } {
  const upstreamMsg = params.upstreamErrorMessage || undefined;
  const upstreamCode = params.upstreamErrorCode || undefined;

  if (params.error instanceof KieUpstreamError) {
    const msg = params.error.upstreamMessage || params.error.message;
    if (params.error.isTimeout || msg.toLowerCase().includes('timeout')) {
      return {
        reason: 'timeout',
        errorMessageInternal: msg,
        errorCodeInternal: (params.error.upstreamCode as any) ?? upstreamCode ?? null,
        httpStatus: params.error.httpStatus,
        rawBody: params.error.rawBody,
      };
    }
    return {
      reason: 'upstream_failed',
      errorMessageInternal: msg,
      errorCodeInternal: (params.error.upstreamCode as any) ?? upstreamCode ?? null,
      httpStatus: params.error.httpStatus,
      rawBody: params.error.rawBody,
    };
  }

  const msg = (upstreamMsg || (params.error instanceof Error ? params.error.message : '')).toLowerCase();

  if (msg.includes('insufficient credits')) {
    return { reason: 'insufficient_credits', errorMessageInternal: upstreamMsg || msg, errorCodeInternal: upstreamCode ?? null };
  }

  if (msg.includes('invalid') || msg.includes('require') || msg.includes('parameter')) {
    return { reason: 'invalid_input', errorMessageInternal: upstreamMsg || msg, errorCodeInternal: upstreamCode ?? null };
  }

  return { reason: 'unknown', errorMessageInternal: upstreamMsg || (params.error instanceof Error ? params.error.message : undefined), errorCodeInternal: upstreamCode ?? null };
}

async function hasExistingFinalLog(params: {
  userId: string;
  taskId: string;
  action: string;
}): Promise<boolean> {
  const existing = await db
    .select({ id: activityLogsSchema.id })
    .from(activityLogsSchema)
    .where(and(
      eq(activityLogsSchema.userId, params.userId),
      eq(activityLogsSchema.action, params.action),
      eq(activityLogsSchema.resourceId, params.taskId)
    ))
    .limit(1);

  return existing.length > 0;
}

export async function GET(req: Request) {
  try {
    const apiKey = process.env.KIE_API_KEY;
    if (!apiKey) {
      return apiResponse.serverError("Server configuration error: Missing KIE_API_KEY");
    }

    const session = await getSession();
    const userId = session?.user?.id;
    if (!userId) {
      return apiResponse.unauthorized("Authentication required");
    }

    const url = new URL(req.url);
    const rawParams = {
      taskId: url.searchParams.get("taskId"),
      type: url.searchParams.get("type"),
      modelId: url.searchParams.get("modelId") ?? undefined,
    };

    const validationResult = querySchema.safeParse(rawParams);

    if (!validationResult.success) {
      return apiResponse.badRequest(
        `Invalid input: ${validationResult.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ')}`
      );
    }

    const { taskId, type, modelId } = validationResult.data;
    const owner=await taskOwner(taskId);
    if(owner && (owner.userId!==userId||owner.type!==type))return apiResponse.notFound();
    if (type === "image" && (owner?.model === IMAGE_MODEL_ID || modelId === IMAGE_MODEL_ID)) {
      if (owner?.model !== IMAGE_MODEL_ID || (modelId && modelId !== owner.model)) return apiResponse.notFound();
      return apiResponse.success(await refreshImage(taskId, userId, owner.model));
    }
    if(type==="video")return apiResponse.success(await refreshVideo(taskId,owner?.model??modelId,userId,!!owner));
    const client = getKieClient();

    let status: "pending" | "processing" | "success" | "failed" = "pending";
    let resultUrls: string[] = [];
    let upstreamErrorMessage: string | null = null;
    let upstreamErrorCode: string | null = null;

    if (type === "image") {
      // Determine which image status endpoint to use based on modelId
      if (modelId === "gpt4o-image") {
        const imageStatus = await client.get4oImageStatus(taskId);

        if (imageStatus.successFlag === 1) {
          status = "success";
          resultUrls = imageStatus.response?.resultUrls || [];
        } else if (imageStatus.successFlag === 2 || imageStatus.successFlag === 3) {
          status = "failed";
          upstreamErrorMessage = null;
        } else {
          status = "processing";
        }
      } else if (modelId === "flux-kontext-pro" || modelId === "flux-kontext-max") {
        const fluxStatus = await client.getFluxKontextStatus(taskId);

        if (fluxStatus.successFlag === 1) {
          status = "success";
          // Extract URL from response.resultImageUrl (actual API format)
          if (fluxStatus.response?.resultImageUrl) {
            resultUrls = [fluxStatus.response.resultImageUrl];
          } else if (fluxStatus.resultUrls && fluxStatus.resultUrls.length > 0) {
            resultUrls = fluxStatus.resultUrls;
          } else if (fluxStatus.resultUrl) {
            resultUrls = [fluxStatus.resultUrl];
          }
        } else if (fluxStatus.successFlag === 2 || fluxStatus.successFlag === 3) {
          status = "failed";
          upstreamErrorMessage = fluxStatus.errorMessage || null;
          upstreamErrorCode = fluxStatus.errorCode || null;
        } else {
          status = "processing";
        }
      } else if (modelId === "midjourney") {
        const mjStatus = await client.getMidjourneyStatus(taskId);

        if (mjStatus.successFlag === 1 || mjStatus.state === "success") {
          status = "success";
          resultUrls = mjStatus.resultUrls || [];
        } else if (mjStatus.successFlag === 2 || mjStatus.successFlag === 3 || mjStatus.state === "fail") {
          status = "failed";
          upstreamErrorMessage = mjStatus.errorMessage || null;
          upstreamErrorCode = mjStatus.errorCode || null;
        } else {
          status = "processing";
        }
      } else {
        // Nano Banana and others use generic job endpoint
        const jobStatus = await client.getNanoBananaStatus(taskId);

        if (jobStatus.state === "success") {
          status = "success";
          if (jobStatus.resultJson) {
            try {
              const result = JSON.parse(jobStatus.resultJson);
              resultUrls = result.resultUrls || result.result_urls || [];
            } catch {
              // Ignore parse error
            }
          }
        } else if (jobStatus.state === "fail" || jobStatus.state === "failed") {
          status = "failed";
          upstreamErrorMessage = null;
        } else {
          status = "processing";
        }
      }
    } else if (type === "music") {
      const sunoStatus = await client.getSunoStatus(taskId);

      if (sunoStatus.status === "SUCCESS") {
        status = "success";
        // Extract audio URLs from suno data
        if (sunoStatus.response?.sunoData) {
          resultUrls = sunoStatus.response.sunoData.map(track => track.audio_url);
        }
      } else if (sunoStatus.status === "FAILED") {
        status = "failed";
        upstreamErrorMessage = null;
      } else {
        status = "processing";
      }
    }

    // Write succeeded/failed activity logs with sanitized reason and internal error details.
    if ((status === 'success' || status === 'failed') && (type === 'image' || type === 'music')) {
      const action = `${type}_generation_${status === 'success' ? 'succeeded' : 'failed'}`;
      const alreadyLogged = await hasExistingFinalLog({ userId, taskId, action });

      if (!alreadyLogged) {
        if (status === 'success') {
          await createActivityLog({
            action,
            resourceType: type,
            resourceId: taskId,
            metadata: {
              taskId,
              modelId,
              resultUrls,
            },
          }).catch(err => console.error('Failed to log generation success:', err));
        } else {
          const classified = classifyFailureReason({
            upstreamErrorMessage,
            upstreamErrorCode,
          });

          await createActivityLog({
            action,
            resourceType: type,
            resourceId: taskId,
            metadata: {
              taskId,
              modelId,
              reason: classified.reason,
              errorMessageInternal: classified.errorMessageInternal?.slice(0, 300),
              errorCodeInternal: classified.errorCodeInternal ?? null,
              httpStatus: classified.httpStatus ?? null,
              rawBody: classified.rawBody,
            },
          }).catch(err => console.error('Failed to log generation failure:', err));
        }
      }
    }

    return apiResponse.success({
      taskId,
      type,
      status,
      resultUrls,
      isComplete: status === "success" || status === "failed",
      creditsRefunded:false,
    });

  } catch (error: unknown) {
    console.error("Status check failed:", error);
    return apiResponse.serverError("Failed to check status");
  }
}

