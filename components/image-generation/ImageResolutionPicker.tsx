"use client";

import {
  DEFAULT_IMAGE_RESOLUTION,
  IMAGE_PRICES,
  IMAGE_RESOLUTIONS,
  calculateImageCredits,
  type ImageOptions,
} from "@/config/image";
import { KIE_IMAGE_MODELS } from "@/config/models";
import { useTranslations } from "next-intl";

interface Props {
  value: ImageOptions;
  onChange: (options: ImageOptions) => void;
  disabled?: boolean;
}

export function ImageResolutionPicker({ value, onChange, disabled }: Props) {
  const t = useTranslations("NanoBananaVideo.ImageGeneration");
  const { modelId, resolution } = value;
  const choices = IMAGE_RESOLUTIONS.filter((r) =>
    Object.hasOwn(IMAGE_PRICES[modelId], r),
  );
  const button =
    "rounded-md border px-1 py-2 text-sm hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/10";
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="text-sm font-medium">{t("selectModel")}</legend>
      <div className="grid gap-2">
        {KIE_IMAGE_MODELS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={modelId === id}
            className={button}
            onClick={() =>
              onChange({
                modelId: id,
                resolution: Object.hasOwn(IMAGE_PRICES[id], resolution)
                  ? resolution
                  : DEFAULT_IMAGE_RESOLUTION,
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
      <p className="text-sm font-medium">
        {t("parameterPanel.resolution.label")}
      </p>
      <div
        className={
          choices.length === 3
            ? "grid grid-cols-3 gap-2"
            : "grid grid-cols-2 gap-2"
        }
      >
        {choices.map((r) => (
          <button
            type="button"
            key={r}
            aria-pressed={resolution === r}
            className={button}
            onClick={() => onChange({ modelId, resolution: r })}
          >
            {r}
            <span className="block text-xs break-words">
              {calculateImageCredits(modelId, r)} {t("parameterPanel.credits")}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
