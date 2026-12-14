"use client";

import {
  IMAGE_CREDITS,
  IMAGE_RESOLUTIONS,
  type ImageResolution,
} from "@/config/image";
import { useTranslations } from "next-intl";

interface Props {
  value: ImageResolution;
  onChange: (resolution: ImageResolution) => void;
  disabled?: boolean;
}

export function ImageResolutionPicker({ value, onChange, disabled }: Props) {
  const t = useTranslations("NanoBananaVideo.ImageGeneration.parameterPanel");
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-sm font-medium">{t("resolution.label")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {IMAGE_RESOLUTIONS.map((resolution) => (
          <button
            type="button"
            key={resolution}
            aria-pressed={value === resolution}
            className="rounded-md border px-1 py-2 text-sm hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/10"
            onClick={() => onChange(resolution)}
          >
            {resolution}
            <span className="block text-xs">
              {IMAGE_CREDITS[resolution]} {t("credits")}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
