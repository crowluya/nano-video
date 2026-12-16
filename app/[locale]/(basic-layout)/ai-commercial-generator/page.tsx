import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getSession } from "@/lib/auth/server";
import type { Locale } from "@/i18n/routing";
import AdStudioWorkspace from "@/components/ad-studio/AdStudioWorkspace";
import { CommercialLandingSections } from "@/components/ad-studio/CommercialLandingSections";
import css from "@/components/ad-studio/studio.module.css";

interface Props {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ project?: string }>;
}
function description(zh: boolean) {
  return zh
    ? "上传商品图或粘贴链接，选一种风格，制作 6～120 秒商品广告。"
    : "Start with photos or a product link. Pick a style for your 6–120 second ad.";
}
export async function generateMetadata({ params, searchParams }: Props) {
  const { locale } = await params;
  const title =
    locale === "zh"
      ? "AI Commercial Generator – 6～120 秒商品广告生成器"
      : "AI Commercial Generator – Product Ad Videos in 6–120s";
  const meta = await buildSeoMetadata(
    {
      href: "/ai-commercial-generator",
      metaTitle: title,
      metaDescription: description(locale === "zh"),
    },
    locale,
  );
  return {
    ...meta,
    title: { absolute: title },
    ...(Object.hasOwn(await searchParams, "project")
      ? { robots: { index: false, follow: false } }
      : {}),
  };
}
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  const { project } = await searchParams;
  const logged = !!(await getSession())?.user;
  return (
    <div className={css.page}>
      <h1>AI Commercial Generator</h1>
      <p>{description(locale === "zh")}</p>
      <AdStudioWorkspace
        logged={logged}
        zh={locale === "zh"}
        project={
          typeof project === "string" && /^[a-f0-9-]{36}$/.test(project)
            ? project
            : undefined
        }
      />
      <CommercialLandingSections locale={locale} logged={logged} />
    </div>
  );
}
