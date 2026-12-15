import { DEFAULT_LOCALE } from "@/i18n/routing";
import { permanentRedirect } from "next/navigation";
import { getLocale } from "next-intl/server";

export default async function LegacyHome() {
  const locale = await getLocale();
  permanentRedirect(locale === DEFAULT_LOCALE ? "/" : `/${locale}`);
}
