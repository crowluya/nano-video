"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/routing";
import { OMNI_VIDEO_CREDITS } from "@/config/credits";

const shots = [
  [
    "Product showcase",
    "实体商品展示",
    "16:9",
    "A ceramic coffee cup on a walnut table in window light. Push slowly toward the glazed rim. Keep the handle and printed mark fixed. End on a sharp close-up of the glaze.",
  ],
  [
    "Vertical ad",
    "竖屏广告",
    "9:16",
    "Open tight on the embossed cap of a skincare bottle. Pull back smoothly to reveal the entire bottle against soft blue. Keep the label legible, leave the upper third empty for copy and hold the last frame.",
  ],
  [
    "Subtle motion",
    "轻运镜创意动效",
    "16:9",
    "A folded linen shirt rests on a cream backdrop. Track gently to the right as a soft window shadow crosses the fabric. Preserve the seams, buttons and weave. No cuts or added text.",
  ],
] as const;

export function VideoGuide({
  title,
  description,
  pricing,
  zh,
}: {
  title: string;
  description: string;
  pricing: boolean;
  zh: boolean;
}) {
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
              {zh ? "每条视频消耗的积分" : "Credits per video"}
            </caption>
            <thead className="bg-muted">
              <tr>
                <th scope="col" className="text-left p-3">
                  {zh ? "分辨率" : "Quality"}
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
          <p className="my-6 leading-7">
            {zh
              ? "支持 16:9 横屏与 9:16 竖屏，最多 7 张参考图。视频无水印，生成失败自动全额退还积分。"
              : "Choose 16:9 landscape or 9:16 portrait and use up to 7 reference images. Videos have no watermark. Failed generations automatically receive a full credit refund."}
          </p>
          <Button asChild>
            <Link href="/video-generation">
              {zh ? "试拍视频" : "Try the generator"}
            </Link>
          </Button>
        </>
      ) : (
        shots.map(([label, cn, ratio, prompt], i) => (
          <section key={label} className="border-t py-6">
            <h2 className="text-xl font-semibold">
              {zh ? cn : label} · {ratio}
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
                {message === "ok" + i
                  ? zh
                    ? "已复制"
                    : "Copied"
                  : zh
                    ? "复制"
                    : "Copy"}
              </Button>
              <Button asChild>
                <Link
                  href={{
                    pathname: "/video-generation",
                    query: { prompt, mode: "text-to-video", ratio },
                  }}
                >
                  {zh ? "填入生成器" : "Use in Generator"}
                </Link>
              </Button>
            </div>
            {message === "error" + i && (
              <p role="alert">
                {zh
                  ? "请手动选择上方文字复制。"
                  : "Select the text above to copy manually."}
              </p>
            )}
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
          {pricing
            ? zh
              ? "浏览视频提示词"
              : "Explore video prompts"
            : zh
              ? "查看积分表"
              : "View credit costs"}
        </Link>
      </div>
    </article>
  );
}
