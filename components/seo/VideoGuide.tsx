"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { IMAGE_CREDITS } from "@/config/image";
import { WELCOME_BONUS_CREDITS, OMNI_VIDEO_CREDITS } from "@/config/credits";

const shots = [
  [
    "product",
    "16:9",
    "A ceramic coffee cup on a walnut table in window light. Push slowly toward the glazed rim. Keep the handle and printed mark fixed. End on a sharp close-up of the glaze.",
  ],
  [
    "vertical",
    "9:16",
    "Open tight on the embossed cap of a skincare bottle. Pull back smoothly to reveal the entire bottle against soft blue. Keep the label legible, leave the upper third empty for copy and hold the last frame.",
  ],
  [
    "motion",
    "16:9",
    "A folded linen shirt rests on a cream backdrop. Track gently to the right as a soft window shadow crosses the fabric. Preserve the seams, buttons and weave. No cuts or added text.",
  ],
] as const;

export function VideoGuide({
  title,
  description,
  pricing,
}: {
  title: string;
  description: string;
  pricing: boolean;
}) {
  const t = useTranslations("NanoBananaVideo.VideoGuide");
  const [message, setMessage] = useState("");
  return (
    <article className="mx-auto max-w-3xl px-5 py-12 sm:py-20">
      <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight">
        {title}
      </h1>
      <p className="mt-5 mb-8 max-w-prose leading-7 text-muted-foreground">
        {description}
      </p>
      {pricing ? (
        <>
          <table className="w-full text-right tabular-nums text-sm sm:text-base">
            <caption className="pb-3 text-left font-medium">
              {t("video")}
            </caption>
            <thead className="bg-muted">
              <tr>
                <th scope="col" className="text-left p-3">
                  {t("quality")}
                </th>
                {["4", "6", "8", "10"].map((s) => (
                  <th key={s} className="pr-3" scope="col">
                    {s}s
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(OMNI_VIDEO_CREDITS).map(([quality, row]) => (
                <tr key={quality} className="border-b">
                  <th scope="row" className="text-left p-3">
                    {quality === "4k" ? "4K" : quality}
                  </th>
                  {Object.entries(row).map(([seconds, cost]) => (
                    <td key={seconds} className="pr-3">
                      {cost}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="mt-8 w-full text-right tabular-nums text-sm sm:text-base">
            <caption className="pb-3 text-left font-medium">
              Nano Banana 3 · {t("image")}
            </caption>
            <thead className="bg-muted">
              <tr>
                <th scope="col" className="text-left p-3">
                  {t("quality")}
                </th>
                <th scope="col" className="pr-3">
                  {t("image")}
                </th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(IMAGE_CREDITS).map(([resolution, cost]) => (
                <tr key={resolution} className="border-b">
                  <th scope="row" className="text-left p-3">
                    {resolution}
                  </th>
                  <td className="pr-3">{cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-6">
            {t("welcome", { welcomeCredits: WELCOME_BONUS_CREDITS })}
          </p>
          <p className="my-6 leading-7">{t("notes")}</p>
          <Button asChild>
            <Link href="/video-generation">{t("try")}</Link>
          </Button>
        </>
      ) : (
        shots.map(([label, ratio, prompt], i) => (
          <section key={label} className="border-t py-6">
            <h2 className="text-xl font-semibold">
              {t(label)} · {ratio}
            </h2>
            <p className="my-4 leading-7 max-w-prose">{prompt}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(prompt);
                    setMessage("ok" + i);
                  } catch {
                    setMessage("error" + i);
                  }
                }}
              >
                <Copy />
                {message === "ok" + i ? t("copied") : t("copy")}
              </Button>
              <Button asChild>
                <Link
                  href={{
                    pathname: "/video-generation",
                    query: { prompt, mode: "text-to-video", ratio },
                  }}
                >
                  {t("use")}
                </Link>
              </Button>
            </div>
            {message === "error" + i && <p role="alert">{t("manual")}</p>}
          </section>
        ))
      )}
      <div className="mt-8">
        <Link
          className="underline"
          href={
            pricing
              ? "/nano-banana-video-prompts"
              : "/nano-banana-video-pricing-limits"
          }
        >
          {pricing ? t("prompts") : t("costs")}
        </Link>
      </div>
    </article>
  );
}
