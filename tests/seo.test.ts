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
  const urls = (await sitemap()).map((entry) => entry.url);
  assert.equal(urls.length, 90);
  assert.equal(editorialPaths.length, 9);
  for (const locale of LOCALES) {
    const root = host + (locale === "en" ? "" : "/" + locale);
    for (const path of [
      "",
      "/about",
      "/blog",
      "/video-generation",
      "/prompt-generator",
      "/nanabananvideo",
    ])
      assert.ok(urls.includes(root + path));
    const home = await constructMetadata({ path: "/", locale });
    assert.equal(home.alternates?.canonical, root);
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
