"use client";

import { useLocale } from "next-intl";
import { trackFunnel } from "@/lib/analytics/funnel";

const shots = [
  [
    "macro",
    "Macro push-in",
    "商品微距缓推",
    "Push in slowly toward the material texture, keeping the front label in focus.",
  ],
  [
    "unbox",
    "Touch & unbox",
    "手部触感与开箱",
    "A hand gently lifts the lid and brushes the surface. Hold a steady close-up on the texture.",
  ],
  [
    "lighting",
    "Light shift",
    "光影氛围流转",
    "Lock the camera as a soft window reflection drifts across the surface. Keep exposure even.",
  ],
  [
    "vertical",
    "9:16 ad opener",
    "9:16 竖屏广告开场",
    "Open on a close detail, then pull back to a centered vertical hero shot. Leave the upper third clear for copy.",
  ],
] as const;
export function MotionPresets({
  onSelect,
  disabled,
}: {
  onSelect: (text: string, vertical: boolean) => void;
  disabled: boolean;
}) {
  const zh = useLocale() === "zh";
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {shots.map(([id, en, cn, text]) => (
        <button
          type="button"
          key={id}
          disabled={disabled}
          className="min-h-10 rounded-full border px-3 text-xs font-medium hover:border-primary hover:bg-primary/10 disabled:opacity-50"
          onClick={() => {
            onSelect(
              text +
                " Preserve the exact product shape, color and legibility of all printed text.",
              id === "vertical",
            );
            trackFunnel("preset_selected", { preset: id });
          }}
        >
          {zh ? cn : en}
        </button>
      ))}
    </div>
  );
}
