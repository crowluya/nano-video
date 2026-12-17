import { existsSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { editorialPaths } from "../lib/seo/locales";
import { LOCALES } from "../i18n/routing";

test("sitemap, canonical, hreflang and fallback indexing", async () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.nanobananavideo.net///";
  const host = "https://www.nanobananavideo.net";
  function mock(path: string, exports: object) {
    require.cache[require.resolve(path)] = {
      loaded: true,
      exports,
    } as NodeModule;
  }
  mock("../actions/posts/posts", {
    listPublishedPostsAction: async () => ({ success: false }),
  });
  mock("../lib/getBlogs", { getPosts: async () => ({ posts: [] }) });
  mock("next-intl/server", { getTranslations: async () => () => "" });
  const { default: sitemap } = await import("../app/sitemap");
  const { buildSeoMetadata } = await import("../lib/seo/metadata");
  const { constructMetadata } = await import("../lib/metadata");
  const { default: robots } = await import("../app/robots");
  const rules = robots().rules;
  assert.ok(!Array.isArray(rules));
  assert.ok(Array.isArray(rules.disallow));
  assert.ok(!rules.disallow.includes("/_next/"));
  assert.ok(rules.disallow.includes("/api/"));
  const urls = (await sitemap()).map((entry) => entry.url);
  assert.equal(urls.length, 80);
  assert.ok(urls.every((url) => !url.includes("/nanabananvideo")));
  const { homepageSchemas } = await import("../lib/seo/homepage");
  assert.equal(editorialPaths.length, 10);
  assert.ok(editorialPaths.includes("/ai-commercial-generator"));
  for (const locale of LOCALES) {
    const root = host + (locale === "en" ? "" : "/" + locale);
    for (const path of [
      "",
      "/about",
      "/blog",
      "/video-generation",
      "/prompt-generator",
    ])
      assert.ok(urls.includes(root + path));
    const schemas = homepageSchemas(locale, "Description", [
      { question: "Question", answer: "Answer" },
    ]);
    assert.deepEqual(schemas.map((s) => s["@type"]), [
      "WebSite", "SoftwareApplication", "FAQPage",
    ]);
    assert.ok(schemas.every((s) => s.url === root && s.inLanguage === locale));
    assert.doesNotMatch(JSON.stringify(schemas), /aggregateRating|VideoObject/);
    assert.equal(schemas[2].mainEntity[0].acceptedAnswer.text, "Answer");
    const home = await constructMetadata({ path: "/", locale });
    assert.equal(home.alternates?.canonical, root);
    const image = locale === "zh" || locale === "ja" ? "/og_" + locale + ".png" : "/og.png";
    assert.deepEqual(home.openGraph?.images, [
      { url: host + image, width: 1200, height: 630, alt: "" },
    ]);
    assert.deepEqual(home.twitter?.images, home.openGraph?.images);
    assert.deepEqual(home.icons, {
      icon: "/favicon.ico",
      shortcut: "/logo.png",
      apple: "/apple-touch-icon.png",
    });
    for (const path of [image, ...Object.values(home.icons)]) {
      assert.ok(existsSync("public" + path), path);
    }
    assert.deepEqual(
      home.robots && typeof home.robots === "object" && home.robots.index,
      true,
    );
    for (const href of editorialPaths) {
      const index = locale === "en" || locale === "zh";
      assert.equal(urls.includes(root + href), index);
      const meta = await buildSeoMetadata(
        { href, metaTitle: "Test", metaDescription: "Test" },
        locale,
      );
      assert.deepEqual(meta.robots, {
        index,
        follow: true,
        googleBot: { index, follow: true },
      });
      assert.equal(meta.alternates?.canonical, (index ? root : host) + href);
      assert.deepEqual(meta.alternates?.languages, {
        en: host + href,
        zh: host + "/zh" + href,
        "x-default": host + href,
      });
    }
  }
});
