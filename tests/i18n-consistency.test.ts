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
    read("Landing");
    const page = read("NanoBananaVideo");
    assert.doesNotMatch(
      JSON.stringify([common, page]),
      /Midjourney|Nano Banana Pro\b/i,
    );
    assert.match(page.ImageGeneration.title, /Nano Banana 3/);
    assert.match(page.ImageGeneration.subtitle, /2K/);
    assert.ok(page.ImageGeneration.parameterPanel.credits);
    assert.match(page.VideoGeneration.subtitle, /Gemini Omni 1.1 Flash/);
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
