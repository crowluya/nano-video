"use client";
import { useTranslations } from "next-intl";
import { GEMINI_OMNI_MODEL_ID, KIE_VIDEO_MODELS } from "@/config/models";
import { calculateVideoCredits } from "@/config/credits";

export const defaults = { duration: "8", resolution: "720p" };
export function OmniOptions({
  value,
  onChange,
}: {
  value: typeof defaults;
  onChange: (v: typeof defaults) => void;
}) {
  const t = useTranslations("NanoBananaVideo.VideoGeneration.parameterPanel");
  const model = KIE_VIDEO_MODELS.find((m) => m.id === GEMINI_OMNI_MODEL_ID)!;
  return (
    <div className="space-y-3">
      {(["resolution", "duration"] as const).map((key) => (
        <div key={key}>
          <p className="text-xs text-muted-foreground mb-2">
            {t(key + ".label")}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {model[key === "resolution" ? "resolutions" : "durations"].map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={value[key] === option}
                  className="min-h-10 rounded-md border text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  onClick={() => onChange({ ...value, [key]: option })}
                >
                  {key === "duration"
                    ? option + "s"
                    : option === "4k"
                      ? "4K"
                      : option}
                </button>
              ),
            )}
          </div>
        </div>
      ))}
      <p className="text-xs">
        {t("nativeAudio")} ·{" "}
        {calculateVideoCredits(model.id, value.resolution, value.duration)}{" "}
        {t("credits")}
      </p>
    </div>
  );
}
