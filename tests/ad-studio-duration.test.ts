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
test("TC-04 existing price and welcome grant", () => {
  assert.equal(WELCOME_BONUS_CREDITS, 25);
  for (const r of ["360p", "720p", "1080p"] as const)
    for (let t = 6; t <= 120; t++) {
      const parts = splitDuration(t, 0, false, r);
      assert.equal(
        estimateAdCredits(parts, r),
        parts.reduce(
          (a, d) =>
            a + calculateVideoCredits(GEMINI_OMNI_MODEL_ID, r, String(d)),
          0,
        ),
      );
    }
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
