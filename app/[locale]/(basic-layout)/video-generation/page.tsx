import { InternalLinksSection } from "@/components/seo/InternalLinksSection";
import VideoGenerationPage from "@/components/video-generation/VideoGenerationPage";
import { Locale } from "@/i18n/routing";
import { constructMetadata } from "@/lib/metadata";
import { getInternalLinksUiCopy, getLocalizedInternalLinks } from "@/lib/seo/internal-links-localized";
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
    description: "Generate videos from text, an image, or start and end frames with Gemini Omni 1.1 Flash or Veo 3.1 Fast.",
    locale: locale as Locale,
    path: `/video-generation`,
  });
}

export default async function VideoGenerationRoute({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { locale } = await params;
  const { mode } = await searchParams;
  const initialMode =
    mode === "image-to-video" || mode === "start-end-frame-to-video"
      ? mode
      : "text-to-video";
  const copy = getInternalLinksUiCopy(locale);

  return (
    <div className="w-full">
      <div className="lg:h-screen">
        <VideoGenerationPage key={initialMode} initialMode={initialMode} />
      </div>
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
