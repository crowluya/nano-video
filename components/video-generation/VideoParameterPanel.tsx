"use client";

import { OmniOptions } from "./OmniOptions";
import { Label } from "@/components/ui/label";
import { useTranslations } from "next-intl";
import type { VideoGenerationParams, VideoModel } from "./VideoGenerationPage";

interface VideoParameterPanelProps {
  model: VideoModel | null;
  pairedFrames: boolean;
  params: VideoGenerationParams;
  onParamsChange: (params: VideoGenerationParams) => void;
}

export function VideoParameterPanel({
  model,
  pairedFrames,
  params,
  onParamsChange,
}: VideoParameterPanelProps) {
  const t = useTranslations("NanoBananaVideo.VideoGeneration.parameterPanel");

  if (!model) return null;

  const updateParam = <K extends keyof VideoGenerationParams>(
    key: K,
    value: VideoGenerationParams[K],
  ) => {
    onParamsChange({ ...params, [key]: value });
  };

  return (
    <div className="space-y-4">
      <Label>{t("aspectRatio.label")}</Label>
      <div className="grid grid-cols-2 gap-1.5">
        {(["16:9", "9:16"] as const).map((ratio) => {
          return (
            <button
              type="button"
              key={ratio}
              aria-pressed={params.aspectRatio === ratio}
              onClick={() => updateParam("aspectRatio", ratio)}
              className="min-h-10 text-sm border rounded-md aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-40"
            >
              {ratio}
            </button>
          );
        })}
      </div>
      <OmniOptions
        pairedFrames={pairedFrames}
        value={{
          duration: params.duration ?? "8",
          resolution: params.resolution ?? "720p",
        }}
        onChange={(v) => onParamsChange({ ...params, ...v })}
      />
    </div>
  );
}
