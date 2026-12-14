import { DEFAULT_IMAGE_RESOLUTION, IMAGE_CREDITS } from "@/config/image";
import NanoBananaVideoPage from "@/components/nanabananvideo";
import { calculateVideoCredits, WELCOME_BONUS_CREDITS } from "@/config/credits";
import { DEFAULT_VIDEO_MODEL_ID } from "@/config/models";
import { Locale } from "@/i18n/routing";
import { Metadata } from "next";
import { getTranslations } from "next-intl/server";

type Params = Promise<{ locale: string }>;

type MetadataProps = {
  params: Params;
};

function getOgImageByLocale(locale: string) {
  switch (locale) {
    case "zh":
      return "/og_zh.png";
    case "ja":
      return "/og_ja.png";
    default:
      return "/og.png";
  }
}

export async function generateMetadata({
  params,
}: MetadataProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "Seo" });

  const title = t("title");
  const description = t("description");
  const ogImage = getOgImageByLocale(locale);

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
    alternates: {
      canonical: "/nanabananvideo",
    },
  };
}

export default async function Page() {
  const ogImage = "/og.png";
  const t = await getTranslations("NanoBananaVideo");
  const faqs: { question: string }[] = t.raw("FAQ.items");
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map(({ question }, index) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: {
        "@type": "Answer",
        text: t(`FAQ.items.${index}.answer`, {
          welcomeCredits: WELCOME_BONUS_CREDITS,
          imageCredits: IMAGE_CREDITS[DEFAULT_IMAGE_RESOLUTION],
          videoCredits: calculateVideoCredits(DEFAULT_VIDEO_MODEL_ID, "360p", "4"),
        }),
      },
    })),
  };

  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": "Nano Banana to Video",
    "applicationCategory": "MultimediaApplication",
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "USD"
    },
    "aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": "4.9",
      "ratingCount": "128"
    },
    "description": t("Hero.description"),
    "operatingSystem": "Web Browser"
  };

  const videoSchema = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    "name": "How to Convert Nano Banana to Video",
    "description": t("Hero.description"),
    "thumbnailUrl": ogImage,
    "uploadDate": "2024-01-01T00:00:00Z",
    "duration": "PT5M",
    "contentUrl": "/nanabananvideo#video-Generator"
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(videoSchema) }}
      />
      <NanoBananaVideoPage />
    </>
  );
}
