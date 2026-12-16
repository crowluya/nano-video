import { GEMINI_OMNI_MODEL_ID } from "@/config/models";
import { omniInput } from "@/lib/kie/omni";
import { getKieClient } from "@/lib/kie/client";
import type { Brief, Shot } from "../model";

export function videoRequest(p: Brief, s: Shot) {
  const generationType = "REFERENCE_2_VIDEO" as const;
  const input = omniInput(generationType, p.product.images, {
    aspect_ratio: p.aspectRatio,
    resolution: p.resolution,
    duration: s.durationSeconds,
    prompt:
      s.prompt +
      (s.beats.length > 1 ? "\nCamera beats: " + s.beats.join(" / ") : "") +
      " Preserve reference product shape, color and material. No captions, titles or added graphics. Silent footage, no spoken dialogue.",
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
