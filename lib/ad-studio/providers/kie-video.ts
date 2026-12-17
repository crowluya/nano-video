import { GEMINI_OMNI_MODEL_ID, KIE_VIDEO_MODELS } from "@/config/models";
import { omniInput } from "@/lib/kie/omni";
import { getKieClient } from "@/lib/kie/client";
import { IMAGE_MODEL_ID } from "@/config/image";
import {
  packagingDirection,
  framePrompt,
  selectedKeyframe,
  type Brief,
  type Shot,
} from "../model";

export function frameRequest(p: Brief, s: Shot) {
  return {
    model: IMAGE_MODEL_ID,
    input: {
      image_input: p.product.images,
      aspect_ratio: p.aspectRatio,
      resolution: "2K",
      output_format: "png",
      prompt:
        framePrompt(s) +
        " Keep the reference product identical in shape, branding, color and material. No additional text or graphics.",
    },
  } as const;
}
export function videoRequest(p: Brief, s: Shot) {
  const generationType = "REFERENCE_2_VIDEO" as const;
  const frame = selectedKeyframe(s);
  const images = frame
    ? [
        frame.url,
        ...p.product.images.slice(
          0,
          KIE_VIDEO_MODELS[0].maxReferenceImages - 1,
        ),
      ]
    : p.product.images;
  const input = omniInput(generationType, images, {
    aspect_ratio: p.aspectRatio,
    resolution: p.resolution,
    duration: s.durationSeconds,
    prompt:
      (frame ? "Use reference 1 as opening composition. " : "") +
      s.prompt +
      (s.beats.length > 1 ? "\nCamera beats: " + s.beats.join(" / ") : "") +
      " Preserve reference product shape, color and material. No captions, titles or added graphics. Silent footage, no spoken dialogue. " +
      packagingDirection,
  });
  return {
    generationType,
    request: { model: GEMINI_OMNI_MODEL_ID, input } as const,
  };
}
export async function kieStatus(task: string) {
  const info = await getKieClient().getJobStatus(task);
  if (info.taskId !== task) throw new Error("Mismatched job");
  if (info.state === "fail" || info.state === "failed")
    return "failed" as const;
  if (info.state !== "success") return "pending" as const;
  const result = JSON.parse(info.resultJson ?? "{}");
  const url = result.resultUrls?.[0] ?? result.result_urls?.[0];
  if (typeof url !== "string") throw new Error("Missing clip");
  return { url };
}
