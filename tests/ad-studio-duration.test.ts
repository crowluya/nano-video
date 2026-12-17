import test from "node:test";
import assert from "node:assert/strict";
import {
  splitDuration,
  estimateAdCredits,
  target,
} from "../lib/ad-studio/duration";
import { editShot, selected } from "../lib/ad-studio/model";
import {
  WELCOME_BONUS_CREDITS,
  calculateVideoCredits,
} from "../config/credits";
import { GEMINI_OMNI_MODEL_ID } from "../config/models";
for (const frames of [false, true])
  test(frames ? "TC-02 frame pairs" : "TC-01 all durations", () => {
    for (let t = 6; t <= 120; t++)
      for (let e = 0; e <= 4; e++) {
        if (t - e < 3) {
          assert.throws(() => splitDuration(t, e, frames));
          continue;
        }
        const parts = splitDuration(t, e, frames);
        assert.ok(
          parts.every(
            (d) => Number.isInteger(d) && d >= 3 && d <= (frames ? 10 : 15),
          ),
        );
        assert.equal(
          parts.reduce((a, b) => a + b, e),
          t,
        );
      }
  });
test("TC-03 invalid seconds", () => {
  for (const d of [5, 121, 15.5, NaN, Infinity]) {
    assert.throws(() => splitDuration(d));
    assert.equal(target.safeParse(d).success, false);
  }
});
test("TC-04 Studio rates are independent of shot count and homepage pricing", () => {
  assert.equal(WELCOME_BONUS_CREDITS, 25);
  const rates = { "360p": 8, "720p": 15, "1080p": 22 };
  for (const r of ["360p", "720p", "1080p"] as const) {
    for (let t = 6; t <= 120; t++) {
      const parts = splitDuration(t);
      assert.equal(estimateAdCredits(parts, r), t * rates[r]);
      assert.equal(
        parts.reduce((sum, d) => sum + estimateAdCredits([d], r), 0),
        t * rates[r],
      );
    }
    for (const parts of [[10], [5, 5], [3, 3, 4]])
      assert.equal(estimateAdCredits(parts, r), 10 * rates[r]);
    for (const d of [2, 3.5, 16, NaN])
      assert.throws(() => estimateAdCredits([d], r));
  }
  assert.equal(estimateAdCredits(splitDuration(15, 2), "720p"), 195);
  assert.equal(estimateAdCredits([15], "720p"), 225);
  assert.equal(calculateVideoCredits(GEMINI_OMNI_MODEL_ID, "360p", "4"), 25);
  assert.equal(calculateVideoCredits(GEMINI_OMNI_MODEL_ID, "720p", "5"), 63);
  assert.equal(calculateVideoCredits(GEMINI_OMNI_MODEL_ID, "1080p", "4"), 70);
});
test("TC-05 captions and price do not invalidate footage", () => {
  const input = {
    shotId: crypto.randomUUID(),
    durationSeconds: 6,
    prompt: "Orbit",
    subtitleText: "A",
  };
  const shot = editShot(input);
  shot.versions.push({
    id: "a",
    url: "https://example.org",
    fingerprint: shot.fingerprint,
  });
  shot.selectedAssetId = "a";
  const edit = { ...input, subtitleText: "B", price: "9", music: "off" };
  assert.ok(selected(editShot(edit, shot)));
  assert.equal(editShot({ ...input, prompt: "Tilt" }, shot).stale, true);
  assert.ok(selected(shot));
});
