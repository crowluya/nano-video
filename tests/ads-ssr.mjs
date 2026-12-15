import assert from "node:assert/strict";
const base = process.env.NEXT_PUBLIC_SITE_URL;
assert.ok(base && ["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const path = "/ai-commercial-generator";
const read = async (p) => {
  const res = await fetch(base + p);
  assert.equal(res.status, 200, p);
  return res.text();
};
const map = await read("/sitemap.xml");
for (const lang of [
  "",
  "/zh",
  "/ja",
  "/de",
  "/fr",
  "/it",
  "/nl",
  "/ko",
  "/pl",
  "/ru",
  "/es",
  "/pt",
]) {
  const html = await read(lang + path);
  const indexed = lang === "" || lang === "/zh";
  const canonical = base + (indexed ? lang : "") + path;
  assert.ok(
    html.includes('rel="canonical" href="' + canonical + '"'),
    lang + " canonical",
  );
  assert.equal(
    map.includes("<loc>" + base + lang + path + "</loc>"),
    indexed,
    lang + " sitemap",
  );
  assert.match(
    html,
    indexed
      ? /name="robots" content="index, follow"/
      : /name="robots" content="noindex, follow"/,
  );
  if (!indexed) continue;
  const source = html.replace(/<script[\s\S]*?<\/script>/g, "");
  assert.equal(source.match(/<h1\b/g)?.length, 1);
  assert.match(source, /<h1>AI Commercial Generator<\/h1>/);
  assert.match(source, /<form\b/);
  assert.match(source, /<div[^>]*data-ad-guide/);
  assert.doesNotMatch(source, /<details[^>]*data-ad-guide/);
  const guide = source.slice(source.indexOf("data-ad-guide")).split("</main>")[0];
  assert.equal(guide.match(/<section\b/g)?.length, 7);
  assert.doesNotMatch(source, /Examples and production guide|示例与制作指南/);
  assert.equal(source.match(/<table\b/g)?.length, 2);
  const title = source.match(/<title>(.*?)<\/title>/)?.[1];
  assert.ok(title?.includes("AI Commercial Generator") && title.length <= 60);
  for (const phrase of lang
    ? ["商品卖点", "商品分镜", "五类商品", "传统拍摄", "常见问题", "37 秒"]
    : [
        "Selling points",
        "Product shots",
        "What to film",
        "Studio shoot",
        "Frequently asked",
        "37-second",
      ])
    assert.ok(source.includes(phrase), phrase);
  const schema = Array.from(
    html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    (m) => JSON.parse(m[1]),
  );
  for (const type of ["HowTo", "WebApplication", "FAQPage"])
    assert.ok(schema.some((s) => s["@type"] === type));
  const videos = schema.filter((s) => s["@type"] === "VideoObject");
  assert.equal(videos.length, 6);
  for (const video of videos) {
    assert.match(video.uploadDate, /T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/);
    assert.ok(Number.isFinite(Date.parse(video.uploadDate)));
  }
  for (const href of [
    "/nano-banana-video-generator",
    "/video-generation",
    "/nano-banana-text-to-video",
    "/nano-banana-image-to-video",
    "/nano-banana-video-prompts",
    "/nano-banana-video-pricing-limits",
    "/prompt-generator",
  ])
    assert.ok(source.includes('href="' + lang + href + '"'), lang + href);
}
for (const route of ["/", "/nano-banana-video-generator", "/video-generation"])
  assert.ok((await read(route)).includes('href="' + path + '"'), route);
assert.match(
  await read(path + "?project=" + crypto.randomUUID()),
  /name="robots" content="noindex, nofollow"/,
);
console.log(
  "TC-16/17 SSR, schema, sitemap, metadata, project noindex, links passed",
);
