import { GEMINI_OMNI_MODEL_ID } from "./models";

export const WELCOME_BONUS_CREDITS = 100;
export const OMNI_VIDEO_CREDITS = {
  "360p": { "4": 25, "6": 38, "8": 50, "10": 63 },
  "720p": { "4": 50, "6": 75, "8": 100, "10": 125 },
  "1080p": { "4": 70, "6": 105, "8": 140, "10": 175 },
  "4k": { "4": 140, "6": 210, "8": 280, "10": 350 },
} as const;

export function calculateVideoCredits(
  modelId: string,
  size?: string,
  duration?: string,
): number {
  if (modelId === GEMINI_OMNI_MODEL_ID) {
    const resolution = size === undefined ? "720p" : size;
    const seconds = duration === undefined ? "8" : duration;
    if (
      typeof resolution === "string" &&
      typeof seconds === "string" &&
      Object.hasOwn(OMNI_VIDEO_CREDITS, resolution)
    ) {
      const row =
        OMNI_VIDEO_CREDITS[resolution as keyof typeof OMNI_VIDEO_CREDITS];
      if (Object.hasOwn(row, seconds)) return row[seconds as keyof typeof row];
    }
    throw new Error("Invalid Omni configuration");
  }
  // Historical debit reconciliation only. New submissions use the active model schema.
  if (!/^(veo-3\.1-(fast|start-end-frame|reference)|sora-2-(pro-)?(image|text)-to-video)$/.test(modelId))
    throw new Error("Unknown video model");
  if (modelId.startsWith("veo-3")) return 100;
  if (!modelId.startsWith("sora-2")) throw new Error("Unsupported video model");
  if (!modelId.includes("pro")) return duration === "15" ? 120 : 80;
  return (duration === "15" ? 300 : 150) * (size === "High" ? 2 : 1);
}
