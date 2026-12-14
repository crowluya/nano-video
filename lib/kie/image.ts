import { DEFAULT_IMAGE_RESOLUTION, IMAGE_RESOLUTIONS } from "@/config/image";
import { KIE_IMAGE_MODELS } from "@/config/models";
import { z } from "zod";

const model = KIE_IMAGE_MODELS[0];
export const imageSchema = z
  .object({
    modelId: z.literal(model.id),
    provider: z.literal(model.provider).optional(),
    prompt: z.string().trim().min(1).max(20000),
    generationType: z.enum(["text-to-image", "image-to-image"]).optional(),
    images: z
      .array(
        z
          .string()
          .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
      )
      .max(14)
      .optional(),
    aspectRatio: z.enum(model.aspectRatios).default("1:1"),
    resolution: z.enum(IMAGE_RESOLUTIONS).default(DEFAULT_IMAGE_RESOLUTION),
  })
  .strict()
  .refine(
    ({ generationType, images }) =>
      (generationType === "image-to-image") === Boolean(images?.length),
    "Reference images are required only in image-to-image mode",
  );
