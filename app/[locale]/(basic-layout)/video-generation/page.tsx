import { Link } from "@/i18n/routing";
import { InternalLinksSection } from "@/components/seo/InternalLinksSection";
import VideoGenerationPage from "@/components/video-generation/VideoGenerationPage";
import { Locale } from "@/i18n/routing";
import { constructMetadata } from "@/lib/metadata";
import {
  getInternalLinksUiCopy,
  getLocalizedInternalLinks,
} from "@/lib/seo/internal-links-localized";
import { Metadata } from "next";

type Params = Promise<{ locale: string }>;

type MetadataProps = {
  params: Params;
};

export async function generateMetadata({
  params,
}: MetadataProps): Promise<Metadata> {
  const { locale } = await params;

  return constructMetadata({
    page: "VideoGeneration",
    title: "Video Generation - AI Demo",
    description:
      "Generate videos from text, an image, or start and end frames with Gemini Omni 1.2 Flash.",
    locale: locale as Locale,
    path: `/video-generation`,
  });
}

export default async function VideoGenerationRoute({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const { mode, prompt, ratio, still } = await searchParams;
  const initialMode =
    mode === "image-to-video" || mode === "start-end-frame-to-video"
      ? mode
      : "text-to-video";
  const copy = getInternalLinksUiCopy(locale);

  return (
    <div className="w-full">
      <div className="lg:h-[calc(100dvh-4rem)] lg:min-h-[620px]">
        <VideoGenerationPage
          key={JSON.stringify([initialMode, prompt, ratio, still])}
          initialMode={initialMode}
          stillToken={
            typeof still === "string" && /^[a-f0-9-]{36}$/.test(still)
              ? still
              : undefined
          }
          initialPrompt={
            typeof prompt === "string" ? prompt.slice(0, 20000) : ""
          }
          initialRatio={ratio === "9:16" ? ratio : "16:9"}
        />
      </div>
      <Link className="block py-5 text-center font-medium underline underline-offset-4" href="/ai-commercial-generator">
        {locale === "zh" ? "用商品照片制作 15～120 秒广告" : "AI Commercial Generator · Create a 15–120 second product ad"}
      </Link>
      <InternalLinksSection
        eyebrow={copy.videoTool.eyebrow}
        title={copy.videoTool.title}
        description={copy.videoTool.description}
        links={getLocalizedInternalLinks(locale, [
          "videoGenerator",
          "imageToVideo",
          "textToVideo",
          "videoFree",
          "videoPrompts",
          "videoPricingLimits",
        ])}
      />
    </div>
  );
}
