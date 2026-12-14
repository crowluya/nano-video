import { z } from "zod";
import { GEMINI_OMNI_MODEL_ID } from "@/config/models";
import type { GeminiOmniInput, VideoGenerationType } from "./types";

export function validImage(value: string, userId: string) {
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
    return true;
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
  if (!base?.startsWith("https://")) return false;
  const prefix = base + "/video-inputs/" + userId + "/";
  return (
    value.startsWith(prefix) &&
    /^[a-f0-9-]{36}\.(png|jpeg|webp)$/.test(value.slice(prefix.length))
  );
}
export const MAX_INLINE_BYTES = 3 * 1024 * 1024;
export function checkCount(mode: VideoGenerationType, n: number, max: number) {
  switch (mode) {
    case "TEXT_2_VIDEO":
      return n === 0;
    case "IMAGE_2_VIDEO":
      return n === 1;
    case "FIRST_AND_LAST_FRAMES_2_VIDEO":
      return n === 2;
    case "REFERENCE_2_VIDEO":
      return n >= 1 && n <= max;
  }
}
export function videoSchema(userId: string) {
  return z
    .object({
      provider: z.literal("kie").optional(),
      modelId: z.literal(GEMINI_OMNI_MODEL_ID),
      prompt: z.string().trim().min(1).max(20000),
      generationType: z
        .enum([
          "TEXT_2_VIDEO",
          "IMAGE_2_VIDEO",
          "FIRST_AND_LAST_FRAMES_2_VIDEO",
          "REFERENCE_2_VIDEO",
        ])
        .optional(),
      images: z.array(z.string().startsWith("data:")).max(7).optional(),
      imageUrls: z.array(z.string().startsWith("https://")).max(7).optional(),
      imageUrl: z.string().startsWith("https://").optional(),
      aspectRatio: z.enum(["16:9", "9:16"]).optional(),
      resolution: z.enum(["360p", "720p", "1080p", "4k"]).optional(),
      duration: z.enum(["4", "6", "8", "10"]).optional(),
    })
    .strict()
    .transform((v, ctx) => {
      const files = v.images ?? v.imageUrls ?? (v.imageUrl ? [v.imageUrl] : []);
      const mode =
        v.generationType ??
        (
          [
            "TEXT_2_VIDEO",
            "IMAGE_2_VIDEO",
            "FIRST_AND_LAST_FRAMES_2_VIDEO",
          ] as const
        )[files.length] ??
        "REFERENCE_2_VIDEO";
      const aspectRatio =
        v.aspectRatio === "9:16" ? ("9:16" as const) : ("16:9" as const);
      if (
        [v.images, v.imageUrls, v.imageUrl].filter(Boolean).length > 1 ||
        !files.every((f) => validImage(f, userId)) ||
        !checkCount(mode, files.length, 7)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Invalid video parameters or image inputs",
        });
        return z.NEVER;
      }
      return {
        ...v,
        files,
        mode,
        ratio: aspectRatio,
      };
    });
}
export function omniInput(
  mode: VideoGenerationType,
  urls: string[],
  params: Pick<
    GeminiOmniInput,
    "prompt" | "duration" | "resolution" | "aspect_ratio"
  >,
): GeminiOmniInput {
  if (!checkCount(mode, urls.length, 7)) throw new Error("Invalid frame count");
  const { prompt, duration, resolution, aspect_ratio } = params;
  const input = { prompt, duration, resolution, aspect_ratio };
  if (mode === "REFERENCE_2_VIDEO") return { ...input, image_urls: urls };
  if (mode === "FIRST_AND_LAST_FRAMES_2_VIDEO")
    return { ...input, first_frame_url: urls[0], last_frame_url: urls[1] };
  if (mode === "IMAGE_2_VIDEO") return { ...input, first_frame_url: urls[0] };
  return input;
}
