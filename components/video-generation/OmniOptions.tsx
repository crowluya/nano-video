"use client";
import { trackFunnel } from "@/lib/analytics/funnel";
import { useLocale, useTranslations } from "next-intl";
import { GEMINI_OMNI_MODEL_ID, KIE_VIDEO_MODELS } from "@/config/models";
import { calculateVideoCredits, WELCOME_BONUS_CREDITS } from "@/config/credits";

export const draft = { duration: "4", resolution: "360p" };
export const defaults = { duration: "8", resolution: "720p" };
export function OmniOptions({
  value,
  onChange,
}: {
  value: typeof defaults;
  onChange: (v: typeof defaults) => void;
}) {
  const t = useTranslations("NanoBananaVideo.VideoGeneration.parameterPanel");
  const trial = useTranslations("NanoBananaVideo.CTA");
  const zh = useLocale() === "zh";
  const model = KIE_VIDEO_MODELS.find((m) => m.id === GEMINI_OMNI_MODEL_ID)!;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {[draft, defaults].map((preset, index) => (
          <button
            key={preset.resolution}
            type="button"
            aria-pressed={
              value.duration === preset.duration &&
              value.resolution === preset.resolution
            }
            onClick={() => {
              trackFunnel("draft_mode_toggled", {
                quality: index ? "hd" : "draft",
              });
              onChange(preset);
            }}
            className="rounded-lg border px-3 py-2 text-left text-sm aria-pressed:border-primary aria-pressed:bg-primary/10"
          >
            <strong>
              {index
                ? zh
                  ? "高清成片"
                  : "HD video"
                : zh
                  ? "快速草稿试跑"
                  : "Quick draft"}
            </strong>
            <span className="block text-xs">
              {preset.resolution} · {preset.duration}s ·{" "}
              {calculateVideoCredits(
                model.id,
                preset.resolution,
                preset.duration,
              )}{" "}
              {t("credits")}
            </span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {trial("description", {
          welcomeCredits: WELCOME_BONUS_CREDITS,
          videoCredits: calculateVideoCredits(
            model.id,
            draft.resolution,
            draft.duration,
          ),
        })}
      </p>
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
