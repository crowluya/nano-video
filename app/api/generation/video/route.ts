import { createActivityLog } from "@/actions/usage/activity-logs";
import { GEMINI_OMNI_MODEL_ID } from "@/config/models";
import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { taskCreditMappings } from "@/lib/db/schema";
import { getKieClient } from "@/lib/kie";
import {
  checkKieCredits,
  deductKieCredits,
  refundKieCredits,
} from "@/lib/kie/credits";
import { videoSchema, omniInput, MAX_INLINE_BYTES } from "@/lib/kie/omni";
import type { Sora2Model } from "@/lib/kie/types";

export async function POST(req: Request) {
  const userId = (await getSession())?.user.id;
  if (!userId) return apiResponse.unauthorized();
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_INLINE_BYTES)
    return apiResponse.error("Use direct upload for larger images", 413);
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return apiResponse.badRequest("Invalid JSON");
  }
  const parsed = videoSchema(userId).safeParse(payload);
  if (!parsed.success)
    return apiResponse.badRequest("Invalid video parameters or images");
  const requestId = req.headers.get("Idempotency-Key") ?? undefined;
  if (requestId !== undefined && !/^[\w-]{1,128}$/.test(requestId))
    return apiResponse.badRequest("Invalid request ID");
  const v = parsed.data;
  const { modelId, prompt, mode, ratio } = v;
  const omni = modelId === GEMINI_OMNI_MODEL_ID;
  const options = {
    requestId,
    size: v.size,
    resolution: omni ? v.resolution : undefined,
    duration: omni ? v.duration : v.seconds,
  };
  const balance = await checkKieCredits("video", modelId, options);
  if (!balance.hasCredits)
    return apiResponse.badRequest(
      "Insufficient credits. Required: " + balance.required,
    );
  let debit: Awaited<ReturnType<typeof deductKieCredits>> | undefined;
  let taskId: string | undefined;
  try {
    const client = getKieClient();
    const urls = await Promise.all(
      v.files.map(async (file) => {
        if (file.startsWith("https:")) return file;
        const result = await client.uploadFileBase64({
          base64Data: file.split(",")[1],
          uploadPath: "generation/video",
          fileName:
            crypto.randomUUID() + "." + file.slice(11, file.indexOf(";")),
        });
        const url = result.downloadUrl || result.fileUrl;
        if (!url?.startsWith("https://"))
          throw new Error("Image upload failed");
        return url;
      }),
    );
    const site = process.env.NEXT_PUBLIC_SITE_URL;
    const callBackUrl =
      site?.startsWith("https://") &&
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(site).hostname)
        ? new URL("/api/kie/callback", site).href
        : undefined;
    const input = omni
      ? omniInput(mode, urls, {
          prompt,
          duration: v.duration ?? "8",
          resolution: v.resolution ?? "720p",
          aspect_ratio: ratio,
        })
      : undefined;
    debit = await deductKieCredits(
      "video",
      modelId,
      "Video generation",
      options,
    );
    if (!debit.success)
      return debit.error === "Duplicate request"
        ? apiResponse.conflict(debit.error)
        : apiResponse.badRequest("Cannot deduct credits");
    if (input) {
      taskId = await client.generateGeminiOmniVideo({
        model: GEMINI_OMNI_MODEL_ID,
        input,
        callBackUrl,
      });
    } else if (modelId.startsWith("sora-2")) {
      const model = ("sora-2-" +
        (modelId.includes("pro") ? "pro-" : "") +
        (urls.length ? "image" : "text") +
        "-to-video") as Sora2Model;
      taskId = await client.generateSora2Video({
        model,
        callBackUrl,
        input: {
          prompt,
          image_urls: urls.length ? urls : undefined,
          aspect_ratio:
            v.aspect_ratio ??
            (v.aspectRatio === "portrait" ? "portrait" : "landscape"),
          size: v.size,
          n_frames: v.seconds,
          remove_watermark: v.removeWatermark ?? v.remove_watermark ?? true,
        },
      });
    } else {
      taskId = await client.generateVeo3Video({
        model: "veo3_fast",
        generationType: mode,
        aspectRatio: ratio,
        imageUrls: urls.length ? urls : undefined,
        prompt,
        callBackUrl,
      });
    }
    if (!taskId) throw new Error("Missing task ID");
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await db
          .insert(taskCreditMappings)
          .values({ taskId, userId, creditLogId: debit.logId! });
        break;
      } catch (error) {
        console.error(
          "CRITICAL video mapping failure",
          { attempt, taskId, userId, logId: debit.logId },
          error,
        );
        if (attempt === 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 150));
      }
    }
    await createActivityLog({
      action: "video_generation_started",
      resourceType: "video",
      resourceId: taskId,
      metadata: { modelId, creditsUsed: debit.creditsDeducted },
    }).catch(console.error);
    return apiResponse.success({
      taskId,
      modelId,
      creditsUsed: debit.creditsDeducted,
      remainingCredits: debit.remainingCredits,
    });
  } catch (error) {
    console.error("Video submission failed", error);
    if (!taskId && debit?.logId) {
      try {
        const refund = await refundKieCredits(
          debit.creditsDeducted!,
          "Video submission failed",
          debit.logId,
        );
        if (!refund.success) throw new Error(refund.error);
      } catch (refundError) {
        console.error(
          "CRITICAL video refund failure",
          { userId, logId: debit.logId },
          refundError,
        );
      }
    }
    await createActivityLog({
      action: "video_generation_failed",
      resourceType: "video",
      metadata: {
        modelId,
        taskId,
        reason: taskId ? "mapping_failed" : "submission_failed",
      },
    }).catch(console.error);
    return apiResponse.serverError("Failed to generate video");
  }
}
