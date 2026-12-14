import { editorialLocales } from "./locales";
import { Locale } from "@/i18n/routing";
import { constructMetadata } from "@/lib/metadata";

interface SeoMetadataConfig {
  metaTitle: string;
  metaDescription: string;
  href: string;
}

export async function buildSeoMetadata(
  page: SeoMetadataConfig,
  locale: Locale
) {
  const fallback = !editorialLocales.includes(locale);
  return constructMetadata({
    title: page.metaTitle,
    description: page.metaDescription,
    locale: fallback ? "en" : locale,
    noIndex: fallback,
    follow: true,
    availableLocales: editorialLocales,
    path: page.href,
  });
}
