import { createActivityLog } from "@/actions/usage/activity-logs";
import {
  DEFAULT_IMAGE_RESOLUTION,
  IMAGE_MODEL_ID,
  IMAGE_RESOLUTIONS,
} from "@/config/image";
import { KIE_IMAGE_MODELS } from "@/config/models";
import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { taskCreditMappings } from "@/lib/db/schema";
import { getKieClient } from "@/lib/kie";
import { deductKieCredits, refundKieCredits } from "@/lib/kie/credits";
import { z } from "zod";

const inputSchema = z
  .object({
    modelId: z.literal(IMAGE_MODEL_ID),
    provider: z.literal("kie").optional(),
    prompt: z.string().trim().min(1).max(20000),
    generationType: z.enum(["text-to-image", "image-to-image"]).optional(),
    images: z
      .array(
        z
          .string()
          .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
      )
      .max(14)
      .optional(),
    aspectRatio: z.enum(KIE_IMAGE_MODELS[0].aspectRatios).default("1:1"),
    resolution: z.enum(IMAGE_RESOLUTIONS).default(DEFAULT_IMAGE_RESOLUTION),
  })
  .strict()
  .refine(
    ({ generationType, images }) =>
      (generationType === "image-to-image") === Boolean(images?.length),
    "Reference images are required only in image-to-image mode",
  );

export async function POST(req: Request) {
  const parsed = inputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return apiResponse.badRequest(parsed.error.issues[0].message);
  const { modelId, prompt, images, resolution, aspectRatio } = parsed.data;
  const userId = (await getSession())?.user.id;
  if (!userId) return apiResponse.unauthorized();

  const debit = await deductKieCredits(
    "image",
    modelId,
    "Image generation " + resolution,
    { resolution },
  );
  if (!debit.success || !debit.logId) {
    return apiResponse.badRequest(debit.error || "Insufficient credits");
  }

  try {
    const client = getKieClient();
    const urls: string[] = [];
    for (const image of images ?? []) {
      const [header, base64Data] = image.split(",");
      const extension = header.slice(11, header.indexOf(";"));
      const upload = await client.uploadFileBase64({
        base64Data,
        uploadPath: "generation/image",
        fileName: crypto.randomUUID() + "." + extension,
      });
      const url = upload?.downloadUrl || upload?.fileUrl;
      if (!url?.startsWith("https://"))
        throw new Error("Missing reference image URL");
      urls.push(url);
    }
    const site = process.env.NEXT_PUBLIC_SITE_URL;
    const callBackUrl =
      site?.startsWith("https://") &&
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(site).hostname)
        ? new URL("/api/kie/callback", site).href
        : undefined;
    const taskId = await client.generateNanoBananaImage({
      model: modelId,
      callBackUrl,
      input: {
        prompt,
        resolution,
        aspect_ratio: aspectRatio,
        output_format: "png",
        ...(urls.length ? { image_input: urls } : {}),
      },
    });
    if (!taskId) throw new Error("Missing task ID");
    await db
      .insert(taskCreditMappings)
      .values({ taskId, creditLogId: debit.logId, userId });
    await createActivityLog({
      action: "image_generation_started",
      resourceType: "image",
      resourceId: taskId,
      metadata: { modelId, resolution, creditsUsed: debit.creditsDeducted },
    }).catch(() => console.error("Failed to log image task", taskId));
    return apiResponse.success({
      taskId,
      modelId,
      resolution,
      creditsUsed: debit.creditsDeducted,
      remainingCredits: debit.remainingCredits,
    });
  } catch {
    const refund = await refundKieCredits(
      debit.creditsDeducted!,
      "Image submission failed",
      debit.logId,
    ).catch(() => ({ success: false }));
    if (!refund.success) console.error("Image refund failed", debit.logId);
    await createActivityLog({
      action: "image_generation_failed",
      resourceType: "image",
      metadata: {
        modelId,
        resolution,
        creditLogId: debit.logId,
        creditsRefunded: refund.success,
      },
    }).catch(() => console.error("Failed to log image failure", debit.logId));
    return apiResponse.serverError("Failed to start image generation");
  }
}
