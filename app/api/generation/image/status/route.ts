import { IMAGE_MODEL_ID } from "@/config/image";
import { refreshImage } from "@/lib/kie/image-status";
/**
 * Image Generation Status API Route
 * Polling endpoint for checking image generation status
 */

import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import {taskOwner} from "@/lib/kie/video-status";

import { getKieClient } from "@/lib/kie";
import { settleTask } from "@/lib/kie/credits";

import { z } from 'zod';

const statusSchema = z.object({
  taskId: z.string().min(1).max(256).regex(/^[a-zA-Z0-9_-]+$/),
  modelId: z.string(),
});

export async function POST(req: Request) {
  try {
    const rawBody = await req.json();

    const validationResult = statusSchema.safeParse(rawBody);
    if (!validationResult.success) {
      return apiResponse.badRequest(`Invalid input: ${validationResult.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ')}`);
    }

    const { taskId, modelId } = validationResult.data;
    const userId=(await getSession())?.user.id;
    if(!userId)return apiResponse.unauthorized();
    const owner=await taskOwner(taskId);
    if(owner&&(owner.userId!==userId||owner.type!=="image"||(owner.model&&owner.model!==modelId)))return apiResponse.notFound();

    if (modelId === IMAGE_MODEL_ID) {
      if (owner?.model !== modelId) return apiResponse.notFound();
      const result = await refreshImage(taskId, userId, modelId);
      return apiResponse.success({
        status: result.status === "success" ? "completed" : result.status,
        imageUrl: result.resultUrls[0],
        imageUrls: result.resultUrls,
        error: result.status === "failed" ? "Image generation failed" : undefined,
      });
    }

    // Historical tasks may still need final status and refunds.
    const client = getKieClient();
    let imageUrls: string[] = [];
    let status = "processing";

    // Check status based on model
    if (modelId === "google/nano-banana" || modelId === "google/nano-banana-edit" || modelId === "nano-banana-pro") {
      // Nano Banana / Nano Banana Pro
      const nanoStatus = await client.getNanoBananaStatus(taskId);

      if (nanoStatus.state === 'success') {
        status = "completed";
        if (nanoStatus.resultJson) {
          const result = JSON.parse(nanoStatus.resultJson);
          imageUrls = result.resultUrls || result.result_urls || [];
        }
      } else if (nanoStatus.state === 'fail' || nanoStatus.state === 'failed') {
        status = "failed";
      }
    } else if (modelId === "midjourney") {
      // Midjourney
      const mjStatus = await client.getMidjourneyStatus(taskId);

      if (mjStatus.successFlag === 1 || mjStatus.state === 'success') {
        status = "completed";
        if (mjStatus.resultInfoJson?.resultUrls) {
          imageUrls = mjStatus.resultInfoJson.resultUrls.map(item => item.resultUrl);
        } else {
          imageUrls = mjStatus.resultUrls || [];
        }
      } else if (mjStatus.successFlag === 2 || mjStatus.successFlag === 3 || mjStatus.state === 'fail' || mjStatus.state === 'failed') {
        status = "failed";
      }
    } else {
      return apiResponse.badRequest(`Unsupported image model: ${modelId}`);
    }

    // If completed, return the image URL
    if (status === "completed" && imageUrls.length > 0) {
      return apiResponse.success({
        status,
        imageUrl: imageUrls[0],
        imageUrls,
      });
    }

    // If failed, attempt refund
    if (status === "failed") {
      if(owner)await settleTask({taskId,expectedUserId:userId,status:"failed",resourceType:"image",metadata:{modelId}});
      return apiResponse.success({
        status: "failed",
        error: "Image generation failed",
      });
    }

    // Still processing
    return apiResponse.success({
      status: "processing",
    });
  } catch (error: any) {
    console.error("Image status check failed:", error);
    const errorMessage = error?.message || "Failed to check status";
    return apiResponse.serverError(errorMessage);
  }
}
