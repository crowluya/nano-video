import { z } from "zod";
import { KIE_VIDEO_MODELS, OMNI_FRAME_MAX_SECONDS } from "@/config/models";
import type { GeminiOmniInput, VideoGenerationType } from "./types";

const model = KIE_VIDEO_MODELS[0];
export function validImage(value: string, userId: string) {
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
    return true;
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
  if (!base?.startsWith("https://")) return false;
  const adPrefix = base + "/ad-studio/" + userId + "/";
  if (value.startsWith(adPrefix))
    return /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpeg|webp)$/.test(value.slice(adPrefix.length));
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
      provider: z.literal(model.provider).optional(),
      modelId: z.literal(model.id),
      prompt: z.string().trim().min(1).max(20000),
      generationType: z
        .enum([
          "TEXT_2_VIDEO",
          "IMAGE_2_VIDEO",
          "FIRST_AND_LAST_FRAMES_2_VIDEO",
          "REFERENCE_2_VIDEO",
        ])
        .optional(),
      images: z
        .array(z.string().startsWith("data:"))
        .max(model.maxReferenceImages)
        .optional(),
      imageUrls: z
        .array(z.string().startsWith("https://"))
        .max(model.maxReferenceImages)
        .optional(),
      imageUrl: z.string().startsWith("https://").optional(),
      aspectRatio: z.enum(model.aspectRatios).optional(),
      resolution: z.enum(model.resolutions).optional(),
      duration: z.enum(model.durations).optional(),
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
        (mode === "FIRST_AND_LAST_FRAMES_2_VIDEO" &&
          Number(v.duration) > OMNI_FRAME_MAX_SECONDS) ||
        !checkCount(mode, files.length, model.maxReferenceImages)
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
  if (!checkCount(mode, urls.length, model.maxReferenceImages))
    throw new Error("Invalid frame count");
  const { prompt, duration, resolution, aspect_ratio } = params;
  const input = { prompt, duration, resolution, aspect_ratio };
  if (mode === "REFERENCE_2_VIDEO") return { ...input, image_urls: urls };
  if (mode === "FIRST_AND_LAST_FRAMES_2_VIDEO")
    return { ...input, first_frame_url: urls[0], last_frame_url: urls[1] };
  if (mode === "IMAGE_2_VIDEO") return { ...input, first_frame_url: urls[0] };
  return input;
}
