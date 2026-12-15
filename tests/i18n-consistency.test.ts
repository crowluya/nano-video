import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const lang of "en zh ja es fr ko pt de it nl ru pl".split(" "))
  test(lang + " video copy", () => {
    const read = (name: string) =>
      JSON.parse(
        readFileSync("i18n/messages/" + lang + "/" + name + ".json", "utf8"),
      );
    const common = read("common");
    const landing = read("Landing");
    const page = read("NanoBananaVideo");
    assert.match(page.Hero.title, /Nano Banana Video/);
    for (const section of [page.VideoDemo, page.VideoGeneration]) {
      assert.match(section.title, /Nano Banana/);
    }
    assert.match(common.Seo.title, /^Nano Banana Video - .+/);
    const { guideAction, fromPhoto, fromFrames, fromText } = page.VideoDemo;
    assert.match(guideAction, /<home>.+<\/home>/);
    const instructions = [fromPhoto, fromFrames, fromText];
    assert.ok(instructions.every((text) => text?.trim()));
    if (lang === "en") {
      assert.match(guideAction, /<home>nano banana video generator<\/home>/);
      const words = instructions.join(" ").split(/\s+/).length;
      assert.ok(words >= 120 && words <= 160);
    }
    const description = common.Seo.description;
    assert.match(description, /^.{0,12}Nano Banana Video/);
    const limit = ["zh", "ja", "ko"].includes(lang) ? 95 : 155;
    assert.ok(description.length <= limit, description);
    assert.doesNotMatch(
      JSON.stringify([common, page]),
      /Suno|Midjourney|Omni 1\.1|4–10s/i,
    );
    for (const pricing of [landing.Pricing, page.Pricing]) {
      assert.match(pricing.saveTip, /17%/);
      assert.doesNotMatch(pricing.saveTip, /20%/);
    }
    const card = page.Pricing.card;
    assert.doesNotMatch(JSON.stringify(card), /Sora|API Access|All AI Models/i);
    assert.match(
      card.video,
      /Gemini Omni 1\.2 Flash.*360p–4K.*3–15s.*3–10s.*6/,
    );
    assert.match(card.image, /Nano Banana 3.*1K–8K.*Nano Banana Pro.*1K–4K/);
    assert.match(card.save, /\{percent\}/);
    for (const key of ["videos", "drafts", "images"]) {
      assert.match(card[key], /\{count, number\}/);
    }
    assert.match(card.images, /\{resolution\}/);
    assert.match(page.Features.items[3].details[0].description, /6/);
    assert.doesNotMatch(
      JSON.stringify(page.Features.items),
      /2\s*[-–〜]\s*3|Batch Generation|批量生成/i,
    );
    assert.doesNotMatch(
      JSON.stringify(page.Features.items[4]),
      /3\s*[-–〜]\s*10/,
    );
    assert.equal(page.Features.items[4].details[2].description, card.refund);
    assert.match(page.VideoGuide.welcome, /\{welcomeCredits, number\}/);
    assert.match(page.ImageDemo.loginPrompt, /\{welcomeCredits, number\}/);
    for (const text of [page.FAQ.items[1].answer, page.ImageDemo.loginPrompt]) {
      assert.match(text, /\{imageCredits, number\}/);
      assert.match(text, /Nano Banana 3.*2K/);
    }
    const player = page.Hero.player;
    assert.equal(player.titles.length, 3);
    assert.match(player.select, /\{current\}/);
    assert.match(player.position, /\{current\}/);
    assert.match(player.position, /\{total\}/);
    for (const [block, keys] of [
      [
        card,
        "description month year annual popular credits monthlyCredits cta coupon cancel license refund",
      ],
      [page.KeyFeatures, "watermark clean rights license cloud render"],
      [player, "play pause unsupported loading"],
      [
        page.VideoGuide,
        "video image quality notes try product vertical motion copy copied use manual prompts costs",
      ],
      [
        page.ImageGeneration,
        "upload tooLarge fileType readError missingPrompt missingImage failed invalidResponse",
      ],
    ] as const) {
      for (const key of keys.split(" ")) assert.ok(block[key]?.trim(), key);
    }
    assert.match(page.ImageGeneration.title, /Nano Banana 3.*Nano Banana Pro/);
    assert.match(page.ImageGeneration.subtitle, /2K/);
    assert.ok(page.ImageGeneration.parameterPanel.credits);
    assert.match(page.VideoGeneration.subtitle, /Gemini Omni 1\.2 Flash/);
    assert.ok(
      page.VideoGeneration.parameterPanel.nativeAudio &&
        page.VideoGeneration.parameterPanel.credits,
    );
    for (const text of [page.FAQ.items[1].answer, page.CTA.description]) {
      assert.match(text, /\{welcomeCredits, number\}/);
      assert.match(text, /\{videoCredits, number\}/);
    }
    assert.match(JSON.stringify(page.FAQ), /360p–4K/);
  });

test("optional analytics has no dependency on third-party scripts", async () => {
  const { trackFunnel } = await import("../lib/analytics/funnel");
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const key = process.env.NEXT_PUBLIC_GOOGLE_ID;
  const domain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
  try {
    delete process.env.NEXT_PUBLIC_GOOGLE_ID;
    delete process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
    let calls = 0;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        gtag: () => {
          calls++;
          throw Error("blocked");
        },
      },
    });
    trackFunnel("generator_view");
    assert.equal(calls, 0);
    process.env.NEXT_PUBLIC_GOOGLE_ID = "fixture";
    trackFunnel("draft_mode_toggled", { quality: "draft" });
    assert.equal(calls, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
    if (key === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_ID;
    else process.env.NEXT_PUBLIC_GOOGLE_ID = key;
    if (domain === undefined) delete process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
    else process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN = domain;
  }
});

test("homepage, menu and footer use localized product guidance for every link", async () => {
  const { LOCALES } = await import("../i18n/routing");
  const { guidePageIds, p0LandingPageIds } = await import("../lib/seo/internal-links");
  const { getInternalLinksUiCopy, getLocalizedInternalLinks } = await import(
    "../lib/seo/internal-links-localized"
  );
  const ids = [...p0LandingPageIds, ...guidePageIds, ...(["videoGenerationTool", "promptGeneratorTool", "blog"] as const)];
  const english = getInternalLinksUiCopy("en");
  const base = getLocalizedInternalLinks("en", ids);
  for (const locale of LOCALES) {
    const copy = getInternalLinksUiCopy(locale);
    const links = getLocalizedInternalLinks(locale, ids);
    assert.doesNotMatch(
      JSON.stringify([copy, links]),
      /search intent|routing users|dead end|landing page|route traffic|supporting pages|承接|分发|搜索意图|検索意図|intenci[oó]n de b[uú]squeda/i,
    );
    assert.deepEqual(links.map((item) => item.href), base.map((item) => item.href));
    if (locale === "en") continue;
    assert.notEqual(copy.navExplore, english.navExplore);
    assert.notEqual(copy.navGuides, english.navGuides);
    for (const key of ["homeExplore", "homeGuides", "homeStart"] as const) {
      assert.notEqual(copy[key].title, english[key].title, locale);
      assert.notEqual(copy[key].description, english[key].description, locale);
    }
    links.forEach((item, index) => {
      for (const key of ["title", "description", "ctaLabel"] as const) {
        assert.ok(item[key].trim());
        assert.notEqual(item[key], base[index][key], locale + item.href);
      }
    });
  }
});
