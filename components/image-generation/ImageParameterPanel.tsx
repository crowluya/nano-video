"use client";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { ImageResolutionPicker } from "./ImageResolutionPicker";
import type { ImageGenerationParams } from "./ImageGenerationPage";

interface ImageParameterPanelProps {
  params: ImageGenerationParams;
  onParamsChange: (params: ImageGenerationParams) => void;
}

export function ImageParameterPanel({
  params,
  onParamsChange,
}: ImageParameterPanelProps) {
  const t = useTranslations("NanoBananaVideo.ImageGeneration.parameterPanel");

  const updateParam = <K extends keyof ImageGenerationParams>(
    key: K,
    value: ImageGenerationParams[K]
  ) => {
    onParamsChange({ ...params, [key]: value });
  };

  return (
    <div className="space-y-4">
      <ImageResolutionPicker
        value={params}
        onChange={(value) => onParamsChange({ ...params, ...value })}
      />
      {/* Aspect Ratio - Common for all models */}
      <div>
        <Label className="text-xs text-muted-foreground mb-2 block">
          {t("aspectRatio.label")}
        </Label>
        <div className="flex gap-2">
          {(() => {
            const ratios: Array<"1:1" | "16:9" | "9:16"> = ["1:1", "16:9", "9:16"];
            return ratios.map((ratio) => (
              <button
                key={ratio}
                onClick={() => updateParam("aspectRatio", ratio)}
                className={cn(
                  "flex-1 min-w-[60px] px-2 py-2 rounded-md border-2 text-xs transition-all",
                  params.aspectRatio === ratio
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background border-border hover:border-primary/50"
                )}
              >
                {ratio}
              </button>
            ));
          })()}
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          {t("aspectRatio.help")}
        </p>
      </div>

    </div>
  );
}
