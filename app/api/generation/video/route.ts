import { createActivityLog } from "@/actions/usage/activity-logs";
import { DEFAULT_VIDEO_MODEL_ID, getKieVideoModel } from "@/config/models";
import { APIMartVideoClient, parseAPIMartImage } from "@/lib/apimart/video";
import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { taskCreditMappings } from "@/lib/db/schema";
import { getKieClient, KieUpstreamError } from "@/lib/kie";
import type { Veo3AspectRatio } from "@/lib/kie/types";
import { calculateVideoCredits } from "@/config/credits";
import { checkKieCredits, deductKieCredits, refundKieCredits, type CreditDeductionResult } from "@/lib/kie/credits";
import { z } from 'zod';

type FailureReason =
  | 'invalid_input'
  | 'insufficient_credits'
  | 'upload_failed'
  | 'upstream_failed'
  | 'timeout'
  | 'unknown';

function classifyFailureReason(error: unknown): {
  reason: FailureReason;
  errorMessageInternal?: string;
  errorCodeInternal?: string | number | null;
  httpStatus?: number | null;
  rawBody?: string;
} {
  if (error instanceof KieUpstreamError) {
    const msg = error.upstreamMessage || error.message;
    if (error.isTimeout || msg.toLowerCase().includes('timeout')) {
      return {
        reason: 'timeout',
        errorMessageInternal: msg,
        errorCodeInternal: error.upstreamCode ?? null,
        httpStatus: error.httpStatus ?? null,
        rawBody: error.rawBody,
      };
    }
    return {
      reason: 'upstream_failed',
      errorMessageInternal: msg,
      errorCodeInternal: error.upstreamCode ?? null,
      httpStatus: error.httpStatus ?? null,
      rawBody: error.rawBody,
    };
  }

  const msg = (error instanceof Error ? error.message : '').toLowerCase();
  if (msg.includes('insufficient credits')) {
    return { reason: 'insufficient_credits', errorMessageInternal: error instanceof Error ? error.message : undefined, errorCodeInternal: null, httpStatus: null };
  }
  if (msg.includes('upload') || msg.includes('image') && msg.includes('upload')) {
    return { reason: 'upload_failed', errorMessageInternal: error instanceof Error ? error.message : undefined, errorCodeInternal: null, httpStatus: null };
  }
  if (msg.includes('invalid') || msg.includes('require') || msg.includes('parameter')) {
    return { reason: 'invalid_input', errorMessageInternal: error instanceof Error ? error.message : undefined, errorCodeInternal: null, httpStatus: null };
  }
  return { reason: 'unknown', errorMessageInternal: error instanceof Error ? error.message : undefined, errorCodeInternal: null, httpStatus: null };
}

const inputSchema = z.object({
  images: z.array(z.string().startsWith('data:image/')).optional(),
  prompt: z.string().min(1, "Prompt cannot be empty"),
  modelId: z.string(),
  provider: z.string(),
  // Veo 3.1 parameters
  generationType: z.enum(["TEXT_2_VIDEO", "IMAGE_2_VIDEO", "FIRST_AND_LAST_FRAMES_2_VIDEO", "REFERENCE_2_VIDEO"]).optional(),
  aspectRatio: z.enum(["16:9", "9:16", "Auto", "1:1"]).optional(),
  // Sora 2 parameters
  aspect_ratio: z.enum(["portrait", "landscape"]).optional(),
  n_frames: z.enum(["10", "15"]).optional(),
  size: z.enum(["Standard", "High"]).optional(), // Standard = 720p, High = 1080p
  remove_watermark: z.boolean().optional(),
});

export async function POST(req: Request) {
  let creditResult: CreditDeductionResult | undefined;
  let requestedModelId: string | undefined;
  let upstreamProvider: "kie" | "apimart" = "kie";
  let taskId: string | undefined;

  try {
    const rawBody = await req.json();

    const validationResult = inputSchema.safeParse(rawBody);
    if (!validationResult.success) {
      return apiResponse.badRequest(`Invalid input: ${validationResult.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ')}`);
    }

    const {
      images = [],
      prompt,
      modelId,
      provider,
      generationType,
      aspectRatio = "16:9",
      aspect_ratio,
      n_frames,
      size,
      remove_watermark,
    } = validationResult.data;

    requestedModelId = modelId;

    // Validate provider is kie
    if (provider !== "kie") {
      return apiResponse.badRequest("Unsupported provider");
    }

    // Validate model exists
    const modelConfig = getKieVideoModel(modelId);
    if (!modelConfig) {
      return apiResponse.badRequest(`Unknown video model: ${modelId}`);
    }

    const isVeo = modelId.startsWith("veo-3");
    let veoMode = generationType;
    if (isVeo) {
      veoMode ??= (["TEXT_2_VIDEO", "IMAGE_2_VIDEO", "FIRST_AND_LAST_FRAMES_2_VIDEO"] as const)[images.length]
        ?? "REFERENCE_2_VIDEO";

      if (veoMode === "IMAGE_2_VIDEO" && images.length !== 1) {
        return apiResponse.badRequest("IMAGE_2_VIDEO mode requires exactly 1 image");
      }
      if (veoMode === "FIRST_AND_LAST_FRAMES_2_VIDEO" && images.length !== 2) {
        return apiResponse.badRequest("FIRST_AND_LAST_FRAMES_2_VIDEO mode requires exactly 2 images (start and end frames)");
      }
      if (veoMode === "REFERENCE_2_VIDEO") {
        if (images.length < 1 || images.length > 4) {
          return apiResponse.badRequest("REFERENCE_2_VIDEO mode requires 1-4 reference images");
        }
        if (aspectRatio !== "16:9") {
          return apiResponse.badRequest("REFERENCE_2_VIDEO mode only supports 16:9 aspect ratio");
        }
      }
    }

    const userId = (await getSession())?.user?.id;
    if (!userId) return apiResponse.unauthorized("Authentication required");

    let apimartRequest: Parameters<APIMartVideoClient["generateVeoVideo"]>[0] | undefined;
    let apimart: APIMartVideoClient | undefined;
    if (
      process.env.VEO_VIDEO_PROVIDER === "apimart"
      && modelId === DEFAULT_VIDEO_MODEL_ID
      && (aspectRatio === "16:9" || aspectRatio === "9:16")
      && images.length <= 3
      && (veoMode !== "TEXT_2_VIDEO" || images.length === 0)
    ) {
      const apiKey = process.env.APIMART_API_KEY?.trim();
      if (!apiKey) return apiResponse.serverError("Video provider is not configured");

      const inputImages: File[] = [];
      for (const image of images) {
        const file = parseAPIMartImage(image);
        if (!file) return apiResponse.badRequest("Images must be JPEG, PNG or WebP and at most 10 MB each");
        inputImages.push(file);
      }

      apimart = new APIMartVideoClient(apiKey);
      upstreamProvider = "apimart";
      apimartRequest = { prompt, aspectRatio, images: inputImages };
      if (veoMode === "FIRST_AND_LAST_FRAMES_2_VIDEO") apimartRequest.generationType = "frame";
      if (veoMode === "REFERENCE_2_VIDEO") apimartRequest.generationType = "reference";
    }

    // Calculate credits required
    const creditsRequired = calculateVideoCredits(modelId, size, n_frames);

    // Check credits before proceeding
    const creditCheck = await checkKieCredits('video', modelId, {
      size,
      duration: n_frames,
    });
    if (!creditCheck.hasCredits) {
      return apiResponse.badRequest(
        `Insufficient credits. Required: ${creditCheck.required}, Available: ${creditCheck.available}`
      );
    }

    // Deduct credits before generation
    creditResult = await deductKieCredits('video', modelId, `Video generation: ${prompt.slice(0, 50)}...`, {
      size,
      duration: n_frames,
    });
    if (!creditResult.success) {
      return apiResponse.badRequest(creditResult.error || 'Insufficient credits');
    }

    const creditLogId = creditResult.logId;

    // Record activity log
    await createActivityLog({
      action: 'video_generation_started',
      resourceType: 'video',
      metadata: {
        modelId,
        provider: upstreamProvider,
        prompt: prompt.slice(0, 100),
        creditsUsed: creditResult.creditsDeducted,
      },
    });

    if (apimart && apimartRequest) {
      if (!creditLogId) throw new Error("Video credit log is missing");
      taskId = await apimart.generateVeoVideo(apimartRequest);
    } else {
      const client = getKieClient();
      const uploadedImageUrls: string[] = [];
      for (const image of images) {
        const upload = await client.uploadFileBase64({
          base64Data: image.split(',')[1],
          uploadPath: "generation/video",
          fileName: `input-image-${Date.now()}-${Math.random().toString(36).substring(7)}.png`,
        });
        const url = upload?.downloadUrl || upload?.fileUrl;
        if (!url) throw new Error("Image upload returned no URL");
        uploadedImageUrls.push(url);
      }

      if (isVeo) {
        taskId = await client.generateVeo3Video({
          prompt,
          model: "veo3_fast",
          generationType: veoMode,
          aspectRatio: aspectRatio as Veo3AspectRatio,
          imageUrls: uploadedImageUrls.length ? uploadedImageUrls : undefined,
        });
      } else {
        const imageUrl = uploadedImageUrls.length === 1 ? uploadedImageUrls[0] : undefined;
        const soraVariant = modelId.includes("pro") ? "sora-2-pro" : "sora-2";
        const soraMode = imageUrl ? "image-to-video" : "text-to-video";

        taskId = await client.generateSora2Video({
          model: `${soraVariant}-${soraMode}`,
          input: {
            prompt,
            image_urls: imageUrl ? [imageUrl] : undefined,
            aspect_ratio: aspect_ratio || "landscape",
            n_frames: n_frames || "10",
            size,
            remove_watermark: remove_watermark ?? true,
          },
        });
      }
    }

    if (taskId && creditLogId) {
      const storeMapping = db.insert(taskCreditMappings).values({ taskId, creditLogId, userId });
      if (apimart) {
        await storeMapping;
      } else {
        await storeMapping.catch(err => console.error('Failed to store task-credit mapping:', err));
      }
    }

    return apiResponse.success({
      taskId,
      modelId,
      creditsUsed: creditsRequired,
      remainingCredits: creditResult.remainingCredits,
    });
  } catch (error: unknown) {
    console.error("Video generation failed:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate video";
    const clientErrorMessage = "Failed to generate video";
    const classified = classifyFailureReason(error);

    // Refund credits if deduction was successful
    let creditsRefunded = false;
    if (creditResult?.success && creditResult.logId) {
      try {
        const refundResult = await refundKieCredits(
          creditResult.creditsDeducted || 0,
          `Refund for failed video generation: ${errorMessage.slice(0, 50)}`,
          creditResult.logId
        );
        if (refundResult.success) {
          creditsRefunded = true;
          console.log(`Credits refunded: ${refundResult.creditsRefunded}`);
        }
      } catch (refundError) {
        console.error('Failed to refund credits:', refundError);
        // Log but don't fail the request
      }
    }

    // Record activity log for failure
    await createActivityLog({
      action: 'video_generation_failed',
      resourceType: 'video',
      metadata: {
        modelId: requestedModelId,
        provider: upstreamProvider,
        taskId,
        reason: classified.reason,
        error: errorMessage,
        errorMessageInternal: classified.errorMessageInternal?.slice(0, 300),
        errorCodeInternal: classified.errorCodeInternal ?? null,
        httpStatus: classified.httpStatus ?? null,
        rawBody: classified.rawBody,
        creditsRefunded,
      },
    }).catch(err => console.error('Failed to log activity:', err));

    return apiResponse.serverError(clientErrorMessage);
  }
}

