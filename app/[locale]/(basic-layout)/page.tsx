import NanoBananaVideoPage from "@/components/nanabananvideo";
import { faqCredits, homepageSchemas } from "@/lib/seo/homepage";
import { getLocale, getTranslations } from "next-intl/server";

export default async function Home() {
  const locale = await getLocale();
  const t = await getTranslations("NanoBananaVideo");
  const items: { question: string }[] = t.raw("FAQ.items");
  const schemas = homepageSchemas(
    locale,
    t("Hero.description"),
    items.map(({ question }, index) => ({
      question,
      answer: t(`FAQ.items.${index}.answer`, faqCredits),
    })),
  );

  return (
    <>
      {schemas.map((schema) => (
        <script
          key={schema["@type"]}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
          }}
        />
      ))}
      <NanoBananaVideoPage />
    </>
  );
}
