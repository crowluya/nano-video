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
    ? "选择 15～120 秒任意时长，按 Omni 1.2 的镜头节奏自动拆镜，把商品照片制作成多镜头广告。"
    : "Turn product photos into a 15–120 second ad with automatic shot planning, Omni 1.2 footage and a single MP4.";
}
export async function generateMetadata({ params, searchParams }: Props) {
  const { locale } = await params;
  const title =
    locale === "zh"
      ? "AI Commercial Generator – 15～120 秒商品广告生成器"
      : "AI Commercial Generator – Product Ad Videos in 15–120s";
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
