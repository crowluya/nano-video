import { calculateVideoCredits, WELCOME_BONUS_CREDITS } from "@/config/credits";
import { DEFAULT_IMAGE_RESOLUTION, IMAGE_CREDITS } from "@/config/image";
import { DEFAULT_VIDEO_MODEL_ID } from "@/config/models";
import { siteConfig } from "@/config/site";
import { DEFAULT_LOCALE } from "@/i18n/routing";

export const faqCredits = {
  welcomeCredits: WELCOME_BONUS_CREDITS,
  imageCredits: IMAGE_CREDITS[DEFAULT_IMAGE_RESOLUTION],
  videoCredits: calculateVideoCredits(DEFAULT_VIDEO_MODEL_ID, "360p", "4"),
};

export function homepageSchemas(
  locale: string,
  description: string,
  questions: { question: string; answer: string }[],
) {
  const url = siteConfig.url + (locale === DEFAULT_LOCALE ? "" : "/" + locale);
  const common = { "@context": "https://schema.org", url, inLanguage: locale };
  return [
    { ...common, "@type": "WebSite", name: siteConfig.name },
    {
      ...common,
      "@type": "SoftwareApplication",
      name: siteConfig.name,
      description,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web Browser",
    },
    {
      ...common,
      "@type": "FAQPage",
      mainEntity: questions.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ] as const;
}
