import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateVideoCredits as cost,
  WELCOME_BONUS_CREDITS,
  MIN_VIDEO_CREDITS,
  MAX_VIDEO_CREDITS,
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
    [id, "720p", "16"],
    [id, "360p", "2"],
    [id, "1080p", "3.5"],
    [id, "constructor"],
  ])
    assert.throws(() => cost(args[0], args[1], args[2]));
});

test("Omni 1.2 prices each whole second and rounds once per video", () => {
  assert.equal(id, "google/gemini-omni-flash-1-2");
  assert.equal(MIN_VIDEO_CREDITS, 19);
  assert.equal(MAX_VIDEO_CREDITS, 525);
  for (let seconds = 3; seconds <= 15; seconds++) {
    for (const [res, rate] of Object.entries({
      "360p": 6.25,
      "720p": 12.5,
      "1080p": 17.5,
      "4k": 35,
    })) {
      assert.equal(cost(id, res, String(seconds)), Math.ceil(rate * seconds));
    }
  }
  assert.equal(cost("google/gemini-omni-flash-1-1", "360p", "6"), 38);
  assert.throws(() => cost("google/gemini-omni-flash-1-1", "360p", "3"));
});
