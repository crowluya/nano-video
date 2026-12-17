import { Link } from "@/i18n/routing";
import { siteConfig } from "@/config/site";
import { getLocalizedInternalLinks } from "@/lib/seo/internal-links-localized";
import { KEYFRAME_CREDITS, TTS_SHOT_CREDITS } from "@/lib/ad-studio/model";
import { splitDuration, studioRates } from "@/lib/ad-studio/duration";
import { sample, pricing } from "./shared";
import css from "./studio.module.css";

export function CommercialLandingSections({
  locale,
  logged,
}: {
  locale: string;
  logged: boolean;
}) {
  const zh = locale === "zh";
  const t = (en: string, cn: string) => (zh ? cn : en);
  const rates = Object.entries(studioRates)
    .map(([r, rate]) => `${r} ${rate}`)
    .join(zh ? "、" : ", ");
  const url = siteConfig.url + (zh ? "/zh" : "") + "/ai-commercial-generator";
  const gallery = [
    ["realistic-2", t("Coffee · Follow the pour", "咖啡 · 跟拍拉花")],
    ["3d-1", t("Headphones · Studio orbit", "耳机 · 棚拍环绕")],
    ["realistic-1", t("Phone · In-hand demo", "手机 · 手持展示")],
    ["ugc-1", t("Packaging · First look", "包装 · 开箱特写")],
    ["ugc-3", t("Breakfast · Texture close-up", "早餐 · 食材质感")],
    ["ugc-2", t("Activewear · Fit in motion", "运动服 · 动态试穿")],
  ];
  const how = t("How to make a product commercial", "如何制作一条商品广告");
  const steps = zh
    ? [
        "粘贴商品链接，或上传同一件商品的照片，最多六张。",
        "选择总时长，可添加参考视频或已有脚本。核对商品信息并选择创意。",
        "检查分镜、节拍和字幕，先试拍一镜，再生成其余镜头。",
        "预览画面和配乐，检查安全区后导出 MP4。",
      ]
    : [
        "Paste a product link or add up to six photos of one product.",
        "Set the length and optionally add a reference video or script. Check product details and choose a concept.",
        "Review the script and captions. Test one shot before generating the rest.",
        "Preview the music and framing, check the guides and export an MP4.",
      ];
  const faq = zh
    ? [
        [
          "能做 37 秒的广告吗？",
          "可以。6 到 120 秒之间每一秒都能选，片尾包含在总时长里。",
        ],
        [
          "如何自动拆镜？",
          "模型根据商品和目标时长安排节奏。每个 Omni 1.2 片段为 3 到 15 秒，长镜可以包含多个节拍。",
        ],
        [
          "什么时候扣积分？",
          `生成或重做视频只按本次生成的动态画面时长计费，每秒积分为 ${rates}。关键帧每张 ${KEYFRAME_CREDITS} 积分，AI 配音每镜 ${TTS_SHOT_CREDITS} 积分。创意、脚本、分镜、预览、配乐、字幕、静态片尾和导出免费。`,
        ],
        [
          "生成失败怎么办？",
          "系统向上游确认失败后，原路退回该镜头使用的订阅积分和一次性积分。",
        ],
        [
          "支持竖屏吗？",
          "可以导出 9:16 或 16:9 的 MP4，竖屏安全区只在预览显示。",
        ],
        [
          "可以用于商业广告吗？",
          "请确保拥有素材和品牌授权，核对所用模型条款，并在投放前核实商品细节和广告文案。",
        ],
        [
          "改价格还要重新拍吗？",
          "片尾价格、字幕和配乐可以单独修改。保留视频并重新导出即可。",
        ],
        [
          "关闭页面会丢失任务吗？",
          "已提交的任务保存在项目中。重新登录后在我的项目中打开，查看最新进度。",
        ],
      ]
    : [
        [
          "Can I make a 37-second commercial?",
          "Yes. Pick any whole second from 6 to 120. The end card is included in that time.",
        ],
        [
          "How are shots planned?",
          "The planner uses your product brief and runtime. Each Omni 1.2 clip lasts 3–15 seconds and can include several camera beats.",
        ],
        [
          "When do I spend credits?",
          `Pay only for the footage you generate or redo. Rates in credits per second are ${rates}. Optional keyframes cost ${KEYFRAME_CREDITS} credits per image and AI voiceover costs ${TTS_SHOT_CREDITS} per shot. Ideas, scripts, storyboards, previews, music, captions, static end cards and exports are free.`,
        ],
        [
          "What if a shot fails?",
          "After confirming failure, we return the subscription and one-time credits used for that shot to their original balances.",
        ],
        [
          "Can I export vertical ads?",
          "Choose a 9:16 or 16:9 MP4. Vertical safety guides appear only in the preview.",
        ],
        [
          "Can I use the ad commercially?",
          "Check your rights to the images and branding, review the model terms and verify product details and claims before publishing.",
        ],
        [
          "Do I need new footage for a price change?",
          "Edit the end card, captions or music and export again using the same footage.",
        ],
        [
          "What happens if I close the page?",
          "Submitted jobs stay with your project. Open My projects after signing in to check progress.",
        ],
      ];
  const schemas = [
    {
      "@type": "WebApplication",
      name: "AI Commercial Generator",
      url,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web",
    },
    {
      "@type": "HowTo",
      name: how,
      step: steps.map((text, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        text,
      })),
    },
    {
      "@type": "FAQPage",
      mainEntity: faq.map(([name, text]) => ({
        "@type": "Question",
        name,
        acceptedAnswer: { "@type": "Answer", text },
      })),
    },
    ...gallery.map(([id, name]) => ({
      "@type": "VideoObject",
      name,
      description: name,
      uploadDate: "2026-01-24T00:00:00Z",
      duration: "PT8S",
      thumbnailUrl: siteConfig.url + "/ads/" + id + ".jpg",
      contentUrl: sample(id),
    })),
  ];
  const formats = zh
    ? [
        "单品亮相",
        "短视频广告",
        "功能演示",
        "多场景试用",
        "产品故事",
        "完整教程",
      ]
    : [
        "Product reveal",
        "Social placement",
        "Feature demo",
        "Use cases",
        "Product story",
        "Full walkthrough",
      ];
  const uses = zh
    ? [
        "家居 · 让灯具从熄灭切到点亮，展示真实光色。",
        "数码 · 先展示接口和按键，再拍上手操作。",
        "美妆 · 用微距呈现质地，避免未经验证的功效承诺。",
        "服饰 · 同一光线下展示剪裁和走动时的垂感。",
        "食品饮料 · 从原料切到倒入、装盘和成品。",
      ]
    : [
        "Home · Switch a lamp on to reveal how the light falls.",
        "Electronics · Show ports and controls before the hands-on demo.",
        "Beauty · Focus on texture and avoid unverified results.",
        "Fashion · Compare the cut at rest and in motion under the same light.",
        "Food and drink · Move from ingredients to the pour and the finished serving.",
      ];
  const comparison = zh
    ? [
        ["方式", "成本", "周期", "改稿与复用"],
        ["AI 广告", "逐镜积分", "取决于生成队列", "只重做变化的镜头"],
        ["实拍", "场地和团队", "需排期", "可能需要补拍"],
        ["达人视频", "创作和授权费", "协商交付", "按合同约定改稿"],
      ]
    : [
        ["Method", "Cost", "Timing", "Changes and reuse"],
        ["AI ad", "Per shot", "Render queue", "Replace individual shots"],
        [
          "Studio shoot",
          "Crew and set",
          "Booking required",
          "May require reshoots",
        ],
        [
          "Creator video",
          "Fee and rights",
          "Agreed delivery",
          "Revision terms vary",
        ],
      ];
  const Guide = logged ? "details" : "div";
  return (
    <>
      {schemas.map((schema, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              ...schema,
            }).replace(/</g, "\\u003c"),
          }}
        />
      ))}
      <Guide className={css.guide} data-ad-guide>
        {logged && (
          <summary>
            {t("Examples and production guide", "示例与制作指南")}
          </summary>
        )}
        <section>
          <h2>{t("Product shots from our gallery", "精选商品分镜")}</h2>
          <div className={css.gallery}>
            {gallery.map(([id, label]) => (
              <figure key={id}>
                <video
                  controls
                  playsInline
                  preload="none"
                  src={sample(id)}
                  poster={"/ads/" + id + ".jpg"}
                />
                <figcaption>{label} · 8s</figcaption>
              </figure>
            ))}
          </div>
        </section>
        <section>
          <h2>{how}</h2>
          <ol>
            {steps.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </section>
        <section>
          <h2>{t("Ad length and shot count", "广告时长与分镜数对照")}</h2>
          <p>
            {t(
              "Example plans include a two-second end card. Adjust the pacing in your storyboard.",
              "以下示例包含两秒片尾，实际节奏可在分镜中调整。",
            )}
          </p>
          <table>
            <thead>
              <tr>
                <th>{t("Length", "总时长")}</th>
                <th>{t("Shots", "分镜数")}</th>
                <th>{t("Placement", "投放场景")}</th>
              </tr>
            </thead>
            <tbody>
              {[6, 12, 37, 58, 83, 120].map((n, i) => (
                <tr key={n}>
                  <td>{n}s</td>
                  <td>{splitDuration(n, 2).length}</td>
                  <td>{formats[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>{t("What to film for your store", "五类商品怎么拍")}</h2>
          {uses.map((s) => (
            <p key={s}>{s}</p>
          ))}
        </section>
        <section>
          <h2>
            {t(
              "AI, studio and creator ads compared",
              "AI 广告、传统拍摄与达人视频对比",
            )}
          </h2>
          <table>
            <thead>
              <tr>
                {comparison[0].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparison.slice(1).map((row) => (
                <tr key={row[0]}>
                  {row.map((s) => (
                    <td key={s}>{s}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>{t("Frequently asked questions", "常见问题")}</h2>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
        <section>
          <h2>{t("More video tools", "更多视频工具")}</h2>
          <nav>
            {getLocalizedInternalLinks(locale, [
              "videoGenerator",
              "imageToVideo",
              "textToVideo",
              "videoPrompts",
              "videoPricingLimits",
              "videoGenerationTool",
              "promptGeneratorTool",
            ]).map((l) => (
              <Link key={l.href} href={l.href}>
                {l.title}
              </Link>
            ))}
            <Link href={pricing}>
              {t("Compare credit plans", "查看积分套餐")}
            </Link>
          </nav>
        </section>
      </Guide>
    </>
  );
}
