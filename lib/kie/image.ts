import {
  DEFAULT_IMAGE_RESOLUTION,
  IMAGE_RESOLUTIONS,
  IMAGE_PRICES,
  IMAGE_MODEL_ID,
  PRO_IMAGE_MODEL_ID,
} from "@/config/image";
import { getKieImageModel, KIE_IMAGE_MODELS } from "@/config/models";
import { z } from "zod";

const [model] = KIE_IMAGE_MODELS;
export const imageSchema = z
  .object({
    modelId: z.enum([IMAGE_MODEL_ID, PRO_IMAGE_MODEL_ID]),
    provider: z.literal(model.provider).optional(),
    prompt: z.string().trim().min(1).max(20000),
    generationType: z.enum(["text-to-image", "image-to-image"]).optional(),
    images: z
      .array(
        z
          .string()
          .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
      )
      .optional(),
    aspectRatio: z.enum(model.aspectRatios).default("1:1"),
    resolution: z.enum(IMAGE_RESOLUTIONS).default(DEFAULT_IMAGE_RESOLUTION),
  })
  .strict()
  .refine(
    ({ modelId, resolution }) =>
      Object.hasOwn(IMAGE_PRICES[modelId], resolution),
    "Unsupported image resolution for this model",
  )
  .refine(
    ({ modelId, images }) =>
      (images?.length ?? 0) <= getKieImageModel(modelId)!.maxReferenceImages,
    "Too many reference images for this model",
  )
  .refine(
    ({ generationType, images }) =>
      (generationType === "image-to-image") === Boolean(images?.length),
    "Reference images are required only in image-to-image mode",
  );
