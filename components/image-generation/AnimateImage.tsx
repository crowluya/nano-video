"use client";

import { MIN_VIDEO_CREDITS } from "@/config/credits";
import { Button } from "@/components/ui/button";
import { uploadGeneratedStill } from "@/components/video-generation/upload";
import { useRouter } from "@/i18n/routing";
import { useLocale } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Clapperboard } from "lucide-react";

export function AnimateImage({ source }: { source: string }) {
  const router = useRouter();
  const zh = useLocale() === "zh";
  const [busy, setBusy] = useState(false);
  async function animate() {
    setBusy(true);
    try {
      const url = await uploadGeneratedStill(source);
      const target = document.getElementById("video-Generator");
      if (target) {
        target.dispatchEvent(new CustomEvent("animate-still", { detail: url }));
        target.scrollIntoView({ behavior: "smooth" });
      } else {
        const token = crypto.randomUUID();
        sessionStorage.setItem("video-still:" + token, url);
        router.push({
          pathname: "/video-generation",
          query: { mode: "image-to-video", still: token },
        });
      }
    } catch {
      toast.error(
        zh
          ? "无法转存图片，请下载后手动上传 PNG、JPEG 或 WebP，最大 10 MB。"
          : "Could not transfer this image. Download and upload a PNG, JPEG or WebP up to 10 MB.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      type="button"
      className="w-full h-auto min-h-11 whitespace-normal"
      disabled={busy}
      onClick={animate}
    >
      <Clapperboard />
      {busy
        ? zh
          ? "正在转存…"
          : "Preparing…"
        : zh
          ? `一键生成视频（${MIN_VIDEO_CREDITS} 积分起）`
          : `Animate this image · from ${MIN_VIDEO_CREDITS} credits`}
    </Button>
  );
}
