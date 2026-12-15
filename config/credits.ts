import { GEMINI_OMNI_MODEL_ID, KIE_VIDEO_MODELS } from "./models";

export const WELCOME_BONUS_CREDITS = 25;
// Keep the original 4/6/8/10 second rates and round fractional credits up.
export const OMNI_CREDITS_PER_SECOND = {
  "360p": 6.25,
  "720p": 12.5,
  "1080p": 17.5,
  "4k": 35,
} as const;

export function calculateVideoCredits(
  modelId: string,
  size?: string,
  duration?: string,
): number {
  if (
    modelId === GEMINI_OMNI_MODEL_ID ||
    modelId === "google/gemini-omni-flash-1-1"
  ) {
    const resolution = size === undefined ? "720p" : size;
    const seconds = duration === undefined ? "8" : duration;
    const allowed: readonly string[] =
      modelId === GEMINI_OMNI_MODEL_ID
        ? KIE_VIDEO_MODELS[0].durations
        : ["4", "6", "8", "10"];
    if (
      typeof resolution !== "string" ||
      !Object.hasOwn(OMNI_CREDITS_PER_SECOND, resolution) ||
      !allowed.includes(seconds)
    )
      throw new Error("Invalid Omni configuration");
    const rate =
      OMNI_CREDITS_PER_SECOND[
        resolution as keyof typeof OMNI_CREDITS_PER_SECOND
      ];
    return Math.ceil(rate * Number(seconds));
  }
  // Historical debit reconciliation only. New submissions use the active model schema.
  if (
    !/^(veo-3\.1-(fast|start-end-frame|reference)|sora-2-(pro-)?(image|text)-to-video)$/.test(
      modelId,
    )
  )
    throw new Error("Unknown video model");
  if (modelId.startsWith("veo-3")) return 100;
  if (!modelId.startsWith("sora-2")) throw new Error("Unsupported video model");
  if (!modelId.includes("pro")) return duration === "15" ? 120 : 80;
  return (duration === "15" ? 300 : 150) * (size === "High" ? 2 : 1);
}

const omni = KIE_VIDEO_MODELS[0];
export const MIN_VIDEO_CREDITS = calculateVideoCredits(
  omni.id,
  "360p",
  omni.durations[0],
);
export const MAX_VIDEO_CREDITS = calculateVideoCredits(
  omni.id,
  "4k",
  omni.durations.at(-1),
);
