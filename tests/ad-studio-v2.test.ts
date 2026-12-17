import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import sharp from "sharp";
import {
  brief,
  defaults,
  editShot,
  selected,
  selectedKeyframe,
  KEYFRAME_CREDITS,
} from "../lib/ad-studio/model";
import {
  estimateAdCredits,
  splitDuration,
  trialPacing,
} from "../lib/ad-studio/duration";
import { normalizePlan } from "../lib/ad-studio/planner";
import { templates } from "../lib/ad-studio/templates";
import { planVariant } from "../lib/ad-studio/variants";
import {
  importImages,
  previewCandidates,
  parseProduct,
  readExternal,
} from "../lib/ad-studio/url-import";
import {
  frameRequest,
  videoRequest,
} from "../lib/ad-studio/providers/kie-video";
import { prepareSequence } from "../lib/ad-studio/providers/fal-compose";
import { mediaTarget } from "../lib/ad-studio/providers/r2-persist";
import { validImage } from "../lib/kie/omni";
import type { AdProject } from "../lib/db/schema";

const base = brief.parse({
  title: "Lamp",
  language: "English",
  resolution: "360p",
  aspectRatio: "9:16",
  targetDurationSeconds: 6,
  endCardSeconds: 0,
  product: {
    brand: "Home",
    images: Array.from(
      { length: 6 },
      (_, i) => "https://example.org/" + i + ".jpg",
    ),
    templateId: "before_after",
    features: "",
    price: "$49",
    cta: "Shop now",
  },
});
function fixture() {
  const shots = [3, 3].map((durationSeconds) => {
    const s = editShot({
      shotId: crypto.randomUUID(),
      durationSeconds,
      prompt: "Pan left",
      subtitleText: "柔光 Soft light",
      voiceoverText: "Look closer",
      keyframePrompt: "Desk lamp",
    });
    s.selectedAssetId = crypto.randomUUID();
    s.versions.push({
      id: s.selectedAssetId,
      url: "https://example.org/lamp.mp4",
      fingerprint: s.fingerprint,
    });
    s.selectedVoiceoverId = crypto.randomUUID();
    s.voiceoverVersions = [
      {
        id: s.selectedVoiceoverId,
        url: "https://example.org/line.mp3",
        durationMs: 500,
        fingerprint: JSON.stringify(["en_female_warm", s.voiceoverText]),
      },
    ];
    return s;
  });
  return {
    ...base,
    shots,
    timeline: { ...defaults, voice: "en_female_warm" },
  } as AdProject;
}
test("V2 duration, presets and 360p trial pricing", () => {
  assert.equal(brief.safeParse({ ...base, endCardSeconds: 4 }).success, false);
  assert.equal(brief.safeParse({ ...base, endCardSeconds: 3 }).success, true);
  assert.deepEqual(
    Object.values(templates).map((t) => [t.seconds, t.end]),
    [
      [10, 0],
      [12, 2],
      [12, 2],
      [18, 2],
    ],
  );
  for (let total = 6; total <= 120; total++)
    for (let end = 0; end <= Math.min(total - 3, 4); end++) {
      const parts = trialPacing(splitDuration(total, end), "360p");
      assert.ok(parts.every((n) => n >= 3 && n <= 15));
      assert.equal(
        parts.reduce((a, b) => a + b, end),
        total,
      );
      const footage = total - end;
      assert.equal(parts[0], footage < 6 ? footage : 3);
      assert.equal(
        estimateAdCredits([parts[0]], "360p"),
        footage < 6 ? footage * 8 : 24,
      );
    }
  assert.deepEqual(
    [3, 4, 5].map((n) => estimateAdCredits([n], "360p")),
    [24, 32, 40],
  );
});
test("V2 rejects invented offers across all five planner fields", () => {
  const invalid = "Only $5";
  const plan = normalizePlan(base, {
    appearance: "lamp",
    shots: [
      {
        prompt: invalid,
        sceneSummary: invalid,
        keyframePrompt: invalid,
        subtitleText: invalid,
        voiceoverText: invalid,
        durationSeconds: 6,
      },
    ],
  });
  assert.equal(plan.shots.length, 2);
  assert.ok(!JSON.stringify(plan.shots).includes(invalid));
});
test("V2 keyframe identity, reference limit, stale video, legacy restoration", () => {
  const [s] = fixture().shots;
  assert.equal(KEYFRAME_CREDITS, 15);
  const request = frameRequest(base, s);
  assert.deepEqual(
    [request.model, request.input.resolution, request.input.image_input],
    ["nano-banana-3", "2K", base.product.images],
  );
  const id = crypto.randomUUID(),
    url = "https://example.org/frame.png";
  s.keyframeVersions = [{ id, url, fingerprint: "Desk lamp" }];
  const changed = editShot({ ...s, selectedKeyframeId: id }, s);
  assert.ok(changed.stale && !selected(changed));
  assert.equal(selectedKeyframe(changed)?.url, url);
  assert.deepEqual(videoRequest(base, changed).request.input.image_urls, [
    url,
    ...base.product.images.slice(0, 5),
  ]);
  assert.ok(
    selected(editShot({ ...changed, selectedKeyframeId: null }, changed)),
  );
  assert.equal(
    selectedKeyframe(
      editShot({ ...changed, keyframePrompt: "new angle" }, changed),
    ),
    undefined,
  );
  assert.throws(
    () =>
      editShot(
        { ...changed, selectedKeyframeId: crypto.randomUUID() },
        changed,
      ),
    /Unknown keyframe/,
  );
});
test("V2 variants retain only reusable assets, guard CTA and leave parent unchanged", async () => {
  const p = fixture(),
    before = structuredClone(p);
  const row = {
    sceneSummary: "台灯细节",
    subtitleText: "柔光",
    voiceoverText: "看看细节",
    prompt: "New scene",
    keyframePrompt: "Marble desk",
  };
  const generate = async () => ({ cta: "购买", shots: [row, row] });
  const hook = await planVariant(p, { mode: "hook" }, async () => ({
    cta: "",
    shots: [row],
  }));
  assert.equal(hook.shots[0].versions.length, 0);
  assert.deepEqual(hook.shots[1], p.shots[1]);
  const changed = await planVariant(p, { mode: "scene" }, generate);
  assert.ok(
    changed.shots.every(
      (s) => !selected(s) && s.keyframePrompt === "Marble desk",
    ),
  );
  const localized = await planVariant(
    p,
    { mode: "localize", language: "中文" },
    generate,
  );
  assert.equal(localized.timeline.voice, "zh_female_promo");
  assert.equal(localized.product.cta, "购买");
  assert.deepEqual(localized.shots.map(selected), p.shots.map(selected));
  assert.ok(
    localized.shots.every(
      (s) => s.voiceoverVersions?.length === 0 && !s.selectedVoiceoverId,
    ),
  );
  await assert.rejects(
    planVariant(p, { mode: "localize", language: "中文" }, async () => ({
      ...(await generate()),
      cta: "优惠 50%",
    })),
    { status: 502 },
  );
  assert.deepEqual(p, before);
});
test("V2 Product graph, Shopify and OG fallback normalize names, images and prices", () => {
  const url = new URL("https://shop.example/products/lamp");
  const html =
    '<html lang="zh-CN"><meta content="Backup" property="og:title"><script type="application/ld+json">' +
    JSON.stringify({
      "@graph": [
        {
          "@type": "Product",
          name: "Desk lamp",
          brand: { name: "Home" },
          description: "<b>Soft</b> light",
          offers: [{ price: 49, priceCurrency: "USD" }],
          image: [
            { url: "/lamp.png" },
            "/lamp.png",
            "http://insecure.example/1.jpg",
            "javascript:alert()",
          ],
        },
      ],
    }) +
    "</script>";
  assert.deepEqual(parseProduct(html, url), {
    title: "Desk lamp",
    brand: "Home",
    features: "Soft light",
    price: "USD 49",
    language: "中文",
    candidateImages: ["https://shop.example/lamp.png"],
  });
  const shop = parseProduct("", url, {
    vendor: "Vendor",
    title: "Lamp",
    images: [{ src: "//cdn.example/a.png" }],
    variants: [{ price: "25" }],
  });
  assert.equal(shop.price, "25");
  assert.equal(shop.candidateImages[0], "https://cdn.example/a.png");
  assert.equal(
    parseProduct('<meta property="og:title" content="Lamps &amp; shades">', url)
      .title,
    "Lamps & shades",
  );
  assert.equal(
    parseProduct('<img src="/a.jpg">'.repeat(8), url).candidateImages.length,
    1,
  );
});
test("V2 every redirect revalidates DNS, limits bytes and stops loops", async () => {
  const signal = AbortSignal.timeout(1000);
  function response(location?: string) {
    return Object.assign(Readable.from([Buffer.from("body")]), {
      headers: { location },
      statusCode: location ? 302 : 200,
    }) as unknown as IncomingMessage;
  }
  let calls = 0;
  const read = (url: string) =>
    readExternal(url, 2, signal, async (source) => {
      await mediaTarget(source, async () => [
        { address: "8.8.8.8", family: 4 },
      ]);
      calls++;
      return response("https://127.0.0.1/private");
    });
  await assert.rejects(read("https://store.example/"), /Non-public/);
  assert.equal(calls, 1);
  await assert.rejects(read("https://[::1]/"));
  await assert.rejects(read("https://store.example:444/"));
  await assert.rejects(
    readExternal("https://store.example/", 2, signal, async () => response()),
    /size limit/,
  );
  await assert.rejects(
    readExternal("https://store.example/", 8, signal, async () =>
      response("/loop"),
    ),
    { status: 422 },
  );
});
test("V2 validated images are re-encoded under a user-owned UUID, invalid bytes rejected", async (t) => {
  const old = process.env.R2_PUBLIC_URL;
  process.env.R2_PUBLIC_URL = "https://cdn.example";
  t.after(() => {
    if (old) process.env.R2_PUBLIC_URL = old;
    else delete process.env.R2_PUBLIC_URL;
  });
  const input = {
    projectId: crypto.randomUUID(),
    images: ["https://shop.example/a.jpeg"],
  };
  const url = new URL(input.images[0]);
  const data = await sharp("public/ads/3d-1.jpg").jpeg().toBuffer();
  const result = await importImages(
    "user",
    input,
    async () => ({ data: Buffer.from(data), url }),
    async ({ key, data, contentType }) => {
      assert.equal(contentType, "image/webp");
      assert.equal((await sharp(data).metadata()).format, "webp");
      assert.ok(key.startsWith("ad-studio/user/" + input.projectId + "/"));
      return { key, url: "https://cdn.example/" + key };
    },
  );
  assert.ok(
    validImage(result.images[0], "user") &&
      !validImage(result.images[0], "other"),
  );
  await assert.rejects(
    importImages("user", input, async () => ({
      url,
      data: Buffer.from("<svg/>"),
    })),
    { status: 422 },
  );
});
test("V2 FFmpeg 6s portrait capsule stays inside safe bounds in both positions", async () => {
  const fixtureMp4 = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=white:size=360x640:duration=6",
    "-c:v",
    "libx264",
    "-movflags",
    "frag_keyframe+empty_moov",
    "-f",
    "mp4",
    "-",
  ]);
  const p = fixture();
  p.shots = [p.shots[0]];
  p.shots[0].durationSeconds = 6;
  p.timeline.captions = true;
  for (const position of ["center", "lower"] as const) {
    p.timeline.captionPosition = position;
    let checked = false;
    await prepareSequence(
      p,
      async (name, data) => {
        const probe = JSON.parse(
          execFileSync(
            "ffprobe",
            ["-v", "error", "-show_streams", "-of", "json", "-"],
            { input: data },
          ).toString(),
        ).streams[0];
        assert.deepEqual(
          [probe.codec_name, probe.width, probe.height, Number(probe.duration)],
          ["h264", 360, 640, 6],
        );
        const png = execFileSync(
          "ffmpeg",
          [
            "-loglevel",
            "error",
            "-i",
            "-",
            "-frames:v",
            "1",
            "-f",
            "image2pipe",
            "-vcodec",
            "png",
            "-",
          ],
          { input: data },
        );
        if (process.env.AD_TEST_FRAMES)
          writeFileSync(
            process.env.AD_TEST_FRAMES + "/" + position + ".png",
            png,
          );
        const pixels = await sharp(png).greyscale().raw().toBuffer();
        const dark: number[] = [];
        pixels.forEach((v, i) => {
          if (v < 100) dark.push(i);
        });
        assert.ok(dark.length > 1200);
        const first = Math.floor(dark[0] / 360),
          last = Math.floor(dark.at(-1)! / 360);
        assert.ok(
          Math.abs((first + last) / 2 - (position === "center" ? 320 : 435)) <
            4,
        );
        assert.ok(
          first > 64 &&
            last < 512 &&
            dark.every((i) => i % 360 >= 28 && i % 360 <= 317),
        );
        checked = true;
        return name;
      },
      { mode: "local", ready: false, clips: [] },
      async () => ({
        body: (async function* () {
          yield fixtureMp4;
        })(),
        size: fixtureMp4.length,
      }),
    );
    assert.ok(checked);
  }
});

test("V2 DNS lookup respects the import deadline", async () => {
  const control = new AbortController();
  const pending = mediaTarget(
    "https://store.example/product",
    () => new Promise(() => {}),
    control.signal,
  );
  control.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
test("V2 worker submits one 2K job and verifies the upstream task ID before accepting its result", async (t) => {
  const { provider } = await import("../lib/ad-studio/providers");
  const p = fixture();
  const s = p.shots[0];
  const job = {
    id: crypto.randomUUID(),
    targetKey: "frame:" + s.shotId,
    kind: "shot_keyframe",
    input: { fingerprint: "Desk lamp" },
  } as import("../lib/db/schema").AdJob;
  const old = process.env.KIE_API_KEY;
  process.env.KIE_API_KEY = "test-only";
  t.after(() => {
    if (old) process.env.KIE_API_KEY = old;
    else delete process.env.KIE_API_KEY;
  });
  let submissions = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      assert.ok(url.endsWith("/api/v1/jobs/createTask"));
      const request = JSON.parse(String(init.body));
      assert.equal(request.model, "nano-banana-3");
      assert.equal(request.input.resolution, "2K");
      assert.equal(request.input.aspect_ratio, "9:16");
      assert.deepEqual(request.input.image_input, base.product.images);
      submissions++;
      return Response.json({ code: 200, data: { taskId: "job-1" } });
    }
    return Response.json({
      code: 200,
      data: {
        taskId: "job-1",
        state: "success",
        resultJson: JSON.stringify({
          resultUrls: ["https://cdn.example/a.png"],
        }),
      },
    });
  });
  const task = await provider.submit(job, p);
  assert.equal(task, "job-1");
  await assert.rejects(
    provider.status({ ...job, providerTaskId: "wrong" }),
    /Mismatched job/,
  );
  assert.deepEqual(await provider.status({ ...job, providerTaskId: task }), {
    url: "https://cdn.example/a.png",
  });
  await assert.rejects(
    provider.submit(
      { ...job, input: { ...job.input, fingerprint: "changed" } },
      p,
    ),
    /Keyframe changed/,
  );
  assert.equal(submissions, 1);
});

const visualRow = {
  sceneSummary: "Show the lamp",
  subtitleText: "Soft light",
  voiceoverText: "Look closer",
  prompt: "Move toward the window",
  keyframePrompt: "Lamp on the sill",
};

test("V2 translates confirmed discounts and certifications both ways without granting new claims", async () => {
  const english = "20% discount, FDA certified, guaranteed";
  const chinese = "20% 折扣 · FDA 认证 · 保证";
  for (const [language, target, facts, translation] of [
    ["English", "中文", english, chinese],
    ["中文", "English", chinese, english],
    ["English", "中文", "20% discount", "优惠 20%"],
    ["English", "中文", "20% off", "20% 折扣"],
    ["中文", "English", "优惠 20%", "20% off"],
    ["English", "中文", "Discounted", "折扣"],
  ]) {
    const p = fixture();
    p.language = language;
    p.product = { ...p.product, features: facts + ", $49" };
    const translate = (text: string) =>
      planVariant(p, { mode: "localize", language: target }, async () => ({
        cta: "Shop now",
        shots: p.shots.map(() => ({ ...visualRow, subtitleText: text })),
      }));
    assert.equal(
      (await translate(translation)).shots[0].subtitleText,
      translation,
    );
    for (const invented of [
      "$4",
      "50% 折扣",
      "ISO 9001 certified",
      "FDA approved",
      "$49 off",
    ]) {
      await assert.rejects(translate(invented), { status: 502 }, invented);
    }
  }
});

test("V2 accepts everyday off but keeps amount-specific offers separate from list prices", async () => {
  const p = fixture();
  const row = {
    ...visualRow,
    prompt: "Warm light reflects off the lamp shade",
    sceneSummary: "Show off the lamp",
    voiceoverText: "Turn off harsh glare",
  };
  const hook = (subtitleText: string) =>
    planVariant(p, { mode: "hook" }, async () => ({
      cta: "",
      shots: [{ ...row, subtitleText }],
    }));
  assert.equal((await hook("Turn off the light")).shots[0].prompt, row.prompt);
  for (const text of ["$49 off", "20% off", "5元优惠", "FDA 认证", "保证"])
    await assert.rejects(hook(text), { status: 502 }, text);
});

test("V2 hook and scene preserve the original CTA and ignore unused model CTA", async () => {
  const p = fixture();
  for (const mode of ["hook", "scene"] as const) {
    const result = await planVariant(p, { mode }, async () => ({
      cta: "90% off",
      shots: mode === "hook" ? [visualRow] : [visualRow, visualRow],
    }));
    assert.equal(result.product.cta, p.product.cta);
  }
});

test("V2 skips header icons and reads product srcset and fallback features", () => {
  const base = new URL("https://shop.example/products/lamp");
  const header = Array.from(
    { length: 30 },
    (_, i) => `<img src="/icon-${i}.SVG?width=48">`,
  ).join("");
  const info = parseProduct(
    header +
      '<img src="/a.ico"><img src="/loading.gif"><main><img src="/hero-product.jpg"><img srcset="/detail.jpg 400w, /large.jpg 900w"></main>',
    base,
    {},
    { description: "", features: ["Soft light", "Brass"] },
  );
  assert.deepEqual(info.candidateImages, [
    "https://shop.example/hero-product.jpg",
    "https://shop.example/detail.jpg",
  ]);
  assert.match(info.features, /Soft light.*Brass/);
});

test("V2 caps the candidate pool and stops only after six decodable thumbnails", async () => {
  const base = new URL("https://shop.example/");
  const html = Array.from(
    { length: 24 },
    (_, i) => `<img src="/photo-${i}.jpg">`,
  ).join("");
  const info = parseProduct(html, base);
  assert.equal(info.candidateImages.length, 18);
  const valid = await sharp("public/ads/3d-1.jpg").jpeg().toBuffer();
  let requests = 0;
  const selected = await previewCandidates(
    info.candidateImages,
    AbortSignal.timeout(12000),
    async (source) => {
      const data = requests++ < 6 ? Buffer.from("<svg/>") : Buffer.from(valid);
      return { url: new URL(source), data };
    },
  );
  assert.equal(requests, 12);
  assert.deepEqual(
    selected.map((c) => c.src),
    info.candidateImages.slice(6, 12),
  );
  assert.ok(
    selected.every((c) => c.preview.startsWith("data:image/webp;base64,")),
  );
});
