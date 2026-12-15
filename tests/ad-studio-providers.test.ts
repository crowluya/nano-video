import assert from "node:assert/strict";
import test from "node:test";
import { defaults, editShot, type Brief } from "../lib/ad-studio/model";
import { videoRequest } from "../lib/ad-studio/providers/kie-video";
import {
  sequence,
  composeInput,
  renderSequence,
  wrapCaption,
} from "../lib/ad-studio/providers/fal-compose";
import { normalizePlan } from "../lib/ad-studio/planner";
import type { AdProject } from "../lib/db/schema";
import { execFileSync } from "node:child_process";
import { verifyCallback } from "../lib/ad-studio/providers";
import { createHmac } from "node:crypto";
const input: Brief = {
  title: "Lamp",
  product: {
    images: ["https://example.org/a.jpg", "https://example.org/b.png"],
    brand: "Light",
    features: "",
    price: "£20",
    cta: "Explore",
  },
  aspectRatio: "9:16",
  resolution: "360p",
  language: "English",
  endCardSeconds: 2,
  targetDurationSeconds: 16,
};
const shots = [6, 8].map((durationSeconds, i) => {
  const s = editShot({
    durationSeconds,
    shotId: crypto.randomUUID(),
    prompt: "Light",
    subtitleText: "灯 Light " + i,
  });
  s.selectedAssetId = crypto.randomUUID();
  s.versions.push({
    id: s.selectedAssetId,
    url: "https://example.org/" + i + ".mp4",
    fingerprint: s.fingerprint,
  });
  return s;
});
const project = { ...input, shots, timeline: defaults } as AdProject;
test("TC-13 explicit Omni references", () => {
  const { request, generationType } = videoRequest(input, shots[0]);
  assert.equal(generationType, "REFERENCE_2_VIDEO");
  assert.deepEqual(request.input.image_urls, input.product.images);
  assert.equal(request.input.last_frame_url, undefined);
});
test("TC-14 single silent visual track with matching captions, card and music", () => {
  const frames = sequence(project);
  assert.deepEqual(
    frames.map((f) => [f.text, f.muted, f.timestamp, f.duration]),
    [
      ["灯 Light 0", true, 0, 6000],
      ["灯 Light 1", true, 6000, 8000],
      ["Light\n£20\nExplore", true, 14000, 2000],
    ],
  );
  const { tracks } = composeInput(project, ["a", "b", "card"], "music");
  assert.deepEqual(
    tracks.map((t) => t.type),
    ["video", "audio"],
  );
  assert.deepEqual(
    tracks[0].keyframes.map((k) => k.url),
    ["a", "b", "card"],
  );
  assert.deepEqual(tracks[1].keyframes, [
    { timestamp: 0, duration: 16000, url: "music" },
  ]);
});
test("TC-14 FFmpeg fixture strips audio and renders PNG overlays", async (t) => {
  const sample = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=red:size=360x640:duration=8",
    "-f",
    "lavfi",
    "-i",
    "sine=duration=8",
    "-c:v",
    "libx264",
    "-movflags",
    "frag_keyframe+empty_moov",
    "-f",
    "mp4",
    "-",
  ]);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(new Uint8Array(sample), {
        headers: { "content-length": String(sample.length) },
      }),
  );
  const output = await renderSequence(project, async (name, data, type) => {
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-count_frames", "-show_streams", "-of", "json", "-"],
        { input: data },
      ).toString(),
    );
    assert.equal(probe.streams.length, 1);
    const s = probe.streams[0];
    if (type === "video/mp4") {
      assert.equal(s.codec_name, "h264");
      assert.deepEqual([s.width, s.height], [360, 640]);
      assert.equal(Number(s.duration), [6, 8, 2][Number(name[5])]);
    } else assert.equal(s.codec_type, "audio");
    return name;
  });
  assert.equal(output.tracks[0].keyframes.length, 3);
});
test("TC-15 invalid script durations and invented prices", () => {
  const result = normalizePlan(input, {
    appearance: "white",
    shots: [
      {
        durationSeconds: 20,
        prompt: "Show discount",
        subtitleText: "Only $99",
      },
      { durationSeconds: 1, prompt: "Turn", subtitleText: "Light" },
    ],
  });
  assert.equal(
    result.shots.reduce((a, b) => a + b.durationSeconds, 2),
    16,
  );
  assert.ok(
    result.shots.every(
      (s) => s.durationSeconds >= 3 && s.durationSeconds <= 15,
    ),
  );
  assert.equal(result.shots[0].subtitleText, "");
});
test("callback capability is scoped to job", () => {
  process.env.AD_CALLBACK_SECRET = crypto.randomUUID();
  const tag = createHmac("sha256", process.env.AD_CALLBACK_SECRET)
    .update("ads/one")
    .digest("hex");
  assert.equal(verifyCallback("one", tag), true);
  assert.equal(verifyCallback("two", tag), false);
  assert.equal(verifyCallback("one", ""), false);
});

test("Planner requests structured Omni text and parses proposed lengths", async (t) => {
  process.env.OPENROUTER_API_KEY = "mock";
  const { planCommercial } = await import("../lib/ad-studio/planner");
  let planned = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes("example.org"))
        return new Response(new Uint8Array([255, 216, 255]), {
          headers: { "content-type": "image/jpeg" },
        });
      const req = JSON.parse(String(init?.body));
      assert.equal(req.model, "google/gemini-omni-1.2-flash");
      assert.equal(
        req.messages
          .at(-1)
          .content.filter((v: { type: string }) => v.type === "image_url")
          .length,
        2,
      );
      planned = true;
      return Response.json({
        id: "test",
        model: req.model,
        created: 1234,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: JSON.stringify({
                appearance: "White lamp",
                shots: ["5", 9].map((durationSeconds) => ({
                  prompt: "Slide left",
                  durationSeconds,
                  subtitleText: "Soft light",
                })),
              }),
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
      });
    },
  );
  const script = await planCommercial(input);
  assert.ok(planned);
  assert.deepEqual(
    script.shots.map((s) => s.durationSeconds),
    [5, 9],
  );
});

test("Keep subtitle words intact and recompute beats when retiming", () => {
  assert.deepEqual(wrapCaption("Experience pure sound.", 19), [
    "Experience pure",
    "sound.",
  ]);
  assert.deepEqual(wrapCaption("画面中的商品", 3), ["画面中", "的商品"]);
  const shot = editShot({
    shotId: crypto.randomUUID(),
    prompt: "Close-up",
    durationSeconds: 12,
    subtitleText: "",
  });
  assert.match(videoRequest(input, shot).request.input.prompt, /8–12s/);
  const shorter = editShot({ ...shot, durationSeconds: 8 }, shot);
  assert.doesNotMatch(
    videoRequest(input, shorter).request.input.prompt,
    /8–12s/,
  );
});
