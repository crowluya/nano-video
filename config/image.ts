export const IMAGE_MODEL_ID = "nano-banana-3";
export const PRO_IMAGE_MODEL_ID = "nano-banana-pro";
export const IMAGE_RESOLUTIONS = ["1K", "2K", "4K", "8K"] as const;
export type ImageResolution = (typeof IMAGE_RESOLUTIONS)[number];
export const DEFAULT_IMAGE_RESOLUTION = "2K";
export const IMAGE_CREDITS = { "1K": 15, "2K": 15, "4K": 30, "8K": 60 };
export const IMAGE_PRICES = {
  [IMAGE_MODEL_ID]: IMAGE_CREDITS,
  [PRO_IMAGE_MODEL_ID]: { "1K": 60, "2K": 60, "4K": 80 },
} as const;

export type ImageModelId = keyof typeof IMAGE_PRICES;
export interface ImageOptions {
  modelId: ImageModelId;
  resolution: ImageResolution;
}
export const defaultImageOptions: ImageOptions = {
  modelId: IMAGE_MODEL_ID,
  resolution: DEFAULT_IMAGE_RESOLUTION,
};

export function isImageModel(id?: string): id is ImageModelId {
  return typeof id === "string" && Object.hasOwn(IMAGE_PRICES, id);
}

export function calculateImageCredits(
  modelId: string,
  resolution: string = DEFAULT_IMAGE_RESOLUTION,
) {
  if (
    !isImageModel(modelId) ||
    !Object.hasOwn(IMAGE_PRICES[modelId], resolution)
  )
    throw new Error("Invalid image configuration");
  const prices: Record<string, number> = IMAGE_PRICES[modelId];
  return prices[resolution];
}
