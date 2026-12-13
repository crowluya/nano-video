"use client";

import { Label } from "@/components/ui/label";
import {
  GEMINI_OMNI_MODEL_ID,
  VEO_3_1_FAST_MODEL_ID,
  KIE_VIDEO_MODELS,
} from "@/config/models";
import { cn } from "@/lib/utils";
import { GenerationTypeType, ImageToVideoMode } from "./GenerationTypeSelector";
import { VideoModel } from "./VideoGenerationPage";

interface VideoModelSelectorProps {
  selectedModel: VideoModel | null;
  onModelChange: (model: VideoModel) => void;
  generationType: GenerationTypeType;
  imageToVideoMode: ImageToVideoMode;
}

export function VideoModelSelector({
  selectedModel,
  onModelChange,
  generationType,
  imageToVideoMode,
}: VideoModelSelectorProps) {
  // Get available models based on generation type
  const getAvailableModels = (): VideoModel[] => {
    return KIE_VIDEO_MODELS.filter(
      (m) => m.id === GEMINI_OMNI_MODEL_ID || m.id === VEO_3_1_FAST_MODEL_ID,
    );
  };

  const models = getAvailableModels();

  if (models.length === 0) return null;

  return (
    <div>
      <Label className="text-xs text-muted-foreground mb-2 block">Model</Label>
      <div className="flex flex-wrap gap-2">
        {models.map((model) => (
          <button
            key={model.id}
            type="button"
            aria-pressed={selectedModel?.id === model.id}
            onClick={() => onModelChange(model)}
            className={cn(
              "px-3 min-h-10 py-1.5 text-sm rounded-md border transition-all",
              selectedModel?.id === model.id
                ? "bg-primary text-primary-foreground border-primary font-semibold"
                : "bg-background border-border hover:border-primary/50",
            )}
          >
            {model.name}
          </button>
        ))}
      </div>
    </div>
  );
}
