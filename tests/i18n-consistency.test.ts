import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const lang of "en zh ja es fr ko pt de it nl ru pl".split(" "))
  test(lang + " video copy", () => {
    const read = (name: string) =>
      JSON.parse(
        readFileSync("i18n/messages/" + lang + "/" + name + ".json", "utf8"),
      );
    read("common");
    read("Landing");
    const page = read("NanoBananaVideo");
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
