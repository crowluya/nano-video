import { getSession } from "@/lib/auth/server";
import { apiResponse } from "@/lib/api-response";
import { createPresignedUploadUrl } from "@/lib/cloudflare/r2";
import { getRateLimiter } from "@/lib/upstash";
import { MAX_VIDEO_IMAGE_BYTES, VIDEO_IMAGE_TYPES } from "@/config/video-images";
import { z } from "zod";
const schema = z.object({
  contentType: z.enum(VIDEO_IMAGE_TYPES),
  size: z
    .number()
    .int()
    .positive()
    .max(MAX_VIDEO_IMAGE_BYTES),
});
const limit = getRateLimiter({
  prefix: "video-inputs",
  maxRequests: 60,
  window: "1 m",
});
export async function POST(req: Request) {
  const userId = (await getSession())?.user.id;
  if (!userId) return apiResponse.unauthorized();
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return apiResponse.badRequest(
      "Invalid image (PNG, JPEG or WebP, 10 MB maximum)",
    );
  if (limit && !(await limit.limit(userId)).success)
    return apiResponse.error("Too many uploads", 429);
  if (!process.env.R2_PUBLIC_URL && process.env.NODE_ENV !== "production")
    return apiResponse.success({ inline: true });
  if (!process.env.R2_PUBLIC_URL?.startsWith("https://"))
    return apiResponse.serverError("HTTPS image storage is not configured");
  const { contentType, size } = body.data;
  const key =
    "video-inputs/" +
    userId +
    "/" +
    crypto.randomUUID() +
    "." +
    contentType.split("/")[1];
  try {
    const upload = await createPresignedUploadUrl({
      key,
      contentType,
      contentLength: size,
      expiresIn: 300,
    });
    return apiResponse.success(upload);
  } catch (error) {
    console.error("Failed to prepare image upload", error);
    return apiResponse.serverError("Failed to prepare image upload");
  }
}
