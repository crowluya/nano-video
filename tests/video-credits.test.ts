import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateVideoCredits as cost,
  WELCOME_BONUS_CREDITS,
} from "../config/credits";
import {
  DEFAULT_VIDEO_MODEL_ID as id,
  GEMINI_OMNI_MODEL_ID,
} from "../config/models";
for (const [resolution, prices] of Object.entries({
  "360p": [25, 38, 50, 63],
  "720p": [50, 75, 100, 125],
  "1080p": [70, 105, 140, 175],
  "4k": [140, 210, 280, 350],
})) {
  prices.forEach((expected, i) =>
    test(resolution + " " + (4 + 2 * i) + "s", () =>
      assert.equal(cost(id, resolution, String(4 + 2 * i)), expected),
    ),
  );
}
test("default and legacy costs", () => {
  assert.equal(id, GEMINI_OMNI_MODEL_ID);
  assert.equal(cost(id), 100);
  assert.equal(WELCOME_BONUS_CREDITS, 25);
  assert.equal(WELCOME_BONUS_CREDITS, cost(id, "360p", "4"));
  assert.equal(cost("veo-3.1-fast"), 100);
  assert.equal(cost("sora-2-image-to-video"), 80);
  assert.equal(cost("sora-2-text-to-video", "Standard", "15"), 120);
  assert.equal(cost("sora-2-pro-image-to-video", "High", "15"), 600);
  assert.equal(cost("sora-2-pro-text-to-video", "Standard", "10"), 150);
  for (const args of [
    ["unknown"],
    ["veo-fake"],
    [id, "4K"],
    [id, "720p", "15"],
    [id, "constructor"],
  ])
    assert.throws(() => cost(args[0], args[1], args[2]));
});
