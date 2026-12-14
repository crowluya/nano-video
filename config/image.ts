export const IMAGE_MODEL_ID = "nano-banana-3";
export const IMAGE_RESOLUTIONS = ["1K", "2K", "4K", "8K"] as const;
export type ImageResolution = (typeof IMAGE_RESOLUTIONS)[number];
export const DEFAULT_IMAGE_RESOLUTION: ImageResolution = "2K";
export const IMAGE_CREDITS: Record<ImageResolution, number> = {
  "1K": 15,
  "2K": 15,
  "4K": 30,
  "8K": 60,
};

export function calculateImageCredits(
  modelId: string,
  resolution: string = DEFAULT_IMAGE_RESOLUTION,
) {
  if (modelId !== IMAGE_MODEL_ID || !Object.hasOwn(IMAGE_CREDITS, resolution)) {
    throw new Error("Invalid image configuration");
  }
  return IMAGE_CREDITS[resolution as ImageResolution];
}
