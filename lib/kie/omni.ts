import { z } from "zod";
import { GEMINI_OMNI_MODEL_ID, getKieVideoModel } from "@/config/models";
import type { GeminiOmniInput, Veo3GenerationType } from "./types";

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
export function checkCount(mode: Veo3GenerationType, n: number, max: number) {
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
      modelId: z.string().refine((id) => !!getKieVideoModel(id)),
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
      aspectRatio: z.enum(["16:9", "9:16", "portrait", "landscape"]).optional(),
      aspect_ratio: z.enum(["portrait", "landscape"]).optional(),
      resolution: z.enum(["360p", "720p", "1080p", "4k"]).optional(),
      duration: z.enum(["4", "6", "8", "10"]).optional(),
      nFrames: z.enum(["10", "15"]).optional(),
      n_frames: z.enum(["10", "15"]).optional(),
      size: z.enum(["Standard", "High"]).optional(),
      removeWatermark: z.boolean().optional(),
      remove_watermark: z.boolean().optional(),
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
      const omni = v.modelId === GEMINI_OMNI_MODEL_ID;
      const sora = v.modelId.startsWith("sora-2");
      const aspectRatio =
        v.aspectRatio === "9:16" ? ("9:16" as const) : ("16:9" as const);
      if (
        [v.images, v.imageUrls, v.imageUrl].filter(Boolean).length > 1 ||
        !files.every((f) => validImage(f, userId)) ||
        !checkCount(mode, files.length, omni ? 7 : 4) ||
        (sora
          ? files.length > 1 ||
            v.duration ||
            v.resolution ||
            v.aspectRatio?.includes(":") ||
            (!v.modelId.includes("pro") && v.size === "High")
          : v.aspectRatio === "portrait" ||
            v.aspectRatio === "landscape" ||
            v.aspect_ratio ||
            v.size ||
            v.n_frames ||
            v.nFrames ||
            v.removeWatermark !== undefined ||
            v.remove_watermark !== undefined) ||
        (!sora &&
          !omni &&
          ((v.duration && v.duration !== "8") ||
            (v.resolution && v.resolution !== "720p") ||
            (mode === "REFERENCE_2_VIDEO" && aspectRatio !== "16:9")))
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
        seconds: v.n_frames ?? v.nFrames ?? ("10" as const),
      };
    });
}
export function omniInput(
  mode: Veo3GenerationType,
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
