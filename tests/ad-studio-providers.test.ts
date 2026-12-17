import {
  boundedBody,
  mediaTarget,
  withSizedBody,
  cleanupExport,
} from "../lib/ad-studio/providers/r2-persist";
import assert from "node:assert/strict";
import test from "node:test";
import {
  defaults,
  editShot,
  subtitles,
  type ExportProgress,
  type Brief,
} from "../lib/ad-studio/model";
import { videoRequest } from "../lib/ad-studio/providers/kie-video";
import {
  sequence,
  overlay,
  composeInput,
  prepareSequence,
  preparedInput,
  type Upload,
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
  assert.match(request.input.prompt, /slow axial push-in.*no 360 orbit/);
});
test("TC-14 single silent visual track with matching captions, card and music", () => {
  const frames = sequence({
    ...project,
    timeline: { ...defaults, captions: true },
  });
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
test("TC-14 FFmpeg fixture strips audio and renders PNG overlays", async () => {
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
  const upload: Upload = async (name, data, type) => {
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
  };
  const download = async () => ({
    body: boundedBody(
      (async function* () {
        yield sample;
      })(),
    ),
    size: sample.length,
  });
  let progress: ExportProgress = { mode: "local", clips: [], ready: false };
  for (let i = 0; i < 4; i++) {
    progress = await prepareSequence(project, upload, progress, download);
    assert.equal(progress.clips.length, Math.min(i + 1, 3));
    assert.equal(progress.ready, i === 3);
  }
  const output = preparedInput(project, progress);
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

test("Planner requests structured Gemini text and parses proposed lengths", async (t) => {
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
      assert.equal(req.model, "google/gemini-3.6-flash");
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
                  prompt: "Push in by 10%",
                  voiceoverText: "Unrequested narration",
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
  const script = await planCommercial({ ...input, timeline: defaults });
  assert.equal(defaults.voice, "off");
  assert.equal(defaults.captions, false);
  assert.equal(defaults.captionPosition, "lower");
  assert.ok(
    script.shots.every(
      (s) => s.voiceoverText === "" && s.prompt === "Push in by 10%",
    ),
  );
  const spoken = await planCommercial({
    ...input,
    timeline: { voice: "en_female_warm" },
  });
  assert.equal(spoken.shots[0].voiceoverText, "Unrequested narration");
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

test("P0-3 camera numbers survive; only confirmed commercial claims are allowed", () => {
  const brief = {
    ...input,
    product: { ...input.product, price: "$99", cta: "Save 20% off" },
  };
  const camera = "35mm lens, 45-degree pan, 3-second dolly, 360 orbit, 2 hands";
  const shot = (subtitleText: string, prompt = camera) =>
    normalizePlan(brief, {
      appearance: "black",
      shots: [{ durationSeconds: 14, prompt, subtitleText }],
    }).shots[0];
  assert.equal(shot("$99 · Save 20% off").prompt, camera);
  assert.equal(shot("$99 · Save 20% off").subtitleText, "$99 · Save 20% off");
  for (const text of [
    "$9",
    "$999",
    "29 USD",
    "10元",
    "5折",
    "50% off",
    "Buy at a discount",
    "FDA approved",
    "ISO 9001",
    "CE certified",
    "保证",
    "官方认证",
    "guaranteed",
  ]) {
    assert.equal(shot(text).subtitleText, "", text);
    assert.notEqual(shot("", text).prompt, text);
  }
});

test("P0-1 missing FFmpeg checkpoints original clips and the card before mixing a single score", async (t) => {
  for (const key of ["FFMPEG_PATH", "AD_EXPORT_MODE"]) {
    const old = process.env[key];
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  process.env.AD_EXPORT_MODE = "local";
  process.env.FFMPEG_PATH = "/nonexistent/ffmpeg";
  const uploads: string[] = [];
  const upload: Upload = async (name, data, type) => {
    uploads.push(name);
    if (name === "card.mp4") {
      const stream = JSON.parse(
        execFileSync(
          "ffprobe",
          ["-v", "error", "-show_streams", "-of", "json", "-"],
          { input: data },
        ).toString(),
      ).streams[0];
      assert.equal(stream.codec_name, "h264");
      assert.equal(Number(stream.duration), 2);
      assert.equal(Number(stream.nb_frames), 60);
      assert.equal(stream.time_base, "1/15360");
      const frame = execFileSync(
        "ffmpeg",
        [
          "-v",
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
      const sharp = (await import("sharp")).default;
      const info = await sharp(frame).metadata();
      const source = await overlay(
        sequence(project).at(-1)!.text,
        true,
        360,
        640,
      );
      const rgb = (bytes: Buffer) =>
        sharp(bytes).removeAlpha().raw().toBuffer();
      const [png, decoded] = await Promise.all([rgb(source), rgb(frame)]);
      assert.equal(decoded.length, png.length);
      // H.264 4:2:0 is lossy at glyph edges. Check each palette color in
      // solid regions as well as the mean error across the entire image.
      const palette = [
        [18, 32, 46],
        [250, 220, 105],
        [255, 255, 255],
      ];
      for (const color of palette) {
        let solid = 0,
          delta = 0;
        for (let i = 0; i < png.length; i += 3) {
          if (!color.every((c, k) => png[i + k] === c)) continue;
          solid++;
          for (let k = 0; k < 3; k++)
            delta += Math.abs(png[i + k] - decoded[i + k]);
        }
        assert.ok(solid > 30);
        assert.ok(
          delta / (solid * 3) < 12,
          JSON.stringify({ color, solid, delta }),
        );
      }
      const error = png.reduce(
        (sum, value, i) => sum + Math.abs(value - decoded[i]),
        0,
      );
      assert.ok(error / png.length < 3);
      assert.deepEqual(
        [type, info.format, info.width, info.height],
        ["video/mp4", "png", 360, 640],
      );
    } else {
      assert.equal(type, "audio/wav");
      assert.equal(data.readUInt32LE(40), 16 * 24000 * 2);
    }
    return "https://cdn.example/" + name;
  };
  const noDownload = async (): Promise<never> =>
    assert.fail("Cloud export tried to download a clip");
  const checkpoint = await prepareSequence(
    project,
    upload,
    undefined,
    noDownload,
    async (url) => {
      assert.equal(url, shots[0].versions[0].url);
      return 15360;
    },
  );
  assert.equal(checkpoint.mode, "cloud");
  assert.equal(checkpoint.ready, false);
  assert.deepEqual(uploads, ["card.mp4"]);
  assert.throws(() => preparedInput(project, checkpoint), /incomplete/);
  const progress = await prepareSequence(
    project,
    upload,
    structuredClone(checkpoint),
    noDownload,
    async () => assert.fail("Reread clip clock"),
  );
  assert.equal(progress.mode, "cloud");
  assert.equal(progress.ready, true);
  assert.deepEqual(uploads, ["card.mp4", "score.wav"]);
  const { tracks } = preparedInput(project, progress);
  assert.deepEqual(
    tracks[0].keyframes.map((f) => [f.url, f.timestamp, f.duration]),
    [
      ["https://example.org/0.mp4", 0, 6000],
      ["https://example.org/1.mp4", 6000, 8000],
      ["https://cdn.example/card.mp4", 14000, 2000],
    ],
  );
  assert.deepEqual(tracks[1].keyframes, [
    { timestamp: 0, duration: 16000, url: "https://cdn.example/score.wav" },
  ]);
  process.env.AD_EXPORT_MODE = "cloud";
  const silent: AdProject = {
    ...project,
    shots: [...shots, ...shots],
    targetDurationSeconds: 28,
    endCardSeconds: 0,
    timeline: { ...defaults, music: "off" },
  };
  const direct = await prepareSequence(silent, upload, undefined, noDownload);
  assert.equal(preparedInput(silent, direct).tracks.length, 1);
  assert.equal(uploads.length, 2);
});
test("P0-1 cleanup stays in the temporary job prefix and reports partial failures", async () => {
  type CommandInput = {
    Prefix?: string;
    Delete?: { Objects: { Key: string }[] };
  };
  const commands: CommandInput[] = [];
  const client = {
    send: async ({ input }: { input: CommandInput }) => {
      commands.push(input);
      if (input.Prefix)
        return {
          Contents: [
            { Key: "ad-studio-tmp/abc/card.png" },
            { Key: "ad-studio-tmp/abcd/card.png" },
            { Key: "ad-studio/u/p/abc-result.mp4" },
          ],
        };
      return commands.length > 2 ? { Errors: [{ Code: "Denied" }] } : {};
    },
  } as unknown as Parameters<typeof cleanupExport>[1];
  await cleanupExport("abc", client);
  assert.equal(commands[0].Prefix, "ad-studio-tmp/abc/");
  assert.deepEqual(commands[1].Delete?.Objects, [
    { Key: "ad-studio-tmp/abc/card.png" },
  ]);
  await assert.rejects(() => cleanupExport("abc", client), /Incomplete/);
});
test("P1-3 rejects non-public addresses including mixed DNS responses", async () => {
  const valid = { address: "93.184.216.34", family: 4 };
  for (const host of [
    "localhost",
    "127.1",
    "10.0.0.1",
    "169.254.169.254",
    "192.168.1.1",
    "172.16.1.1",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "[fd00::1]",
    "[fe80::1]",
    "0.0.0.0",
    "foo.local.",
  ]) {
    await assert.rejects(
      () => mediaTarget("https://" + host + "/a", async () => [valid]),
      /Invalid|Non-public/,
      host,
    );
  }
  const url = "https://cdn.example/a";
  await assert.rejects(
    () =>
      mediaTarget(url, async () => [valid, { address: "10.1.2.3", family: 4 }]),
    /Non-public/,
  );
  assert.deepEqual(
    (await mediaTarget(url, async () => [valid])).endpoint,
    valid,
  );
});
test("P1-3 bounded media handles chunked and known lengths, fails closed on truncation or overflow", async () => {
  const send = async (size?: number, limit = 6) =>
    withSizedBody(
      {
        size,
        body: boundedBody(
          (async function* () {
            yield Buffer.from("abc");
            yield Buffer.from("def");
          })(),
          size,
          limit,
        ),
      },
      async (stream, length) => {
        let s = "";
        for await (const chunk of stream) s += chunk;
        return [s, length];
      },
    );
  for (const size of [undefined, 6])
    assert.deepEqual(await send(size), ["abcdef", 6]);
  await assert.rejects(() => send(undefined, 5), /exceeds/);
  await assert.rejects(() => send(7), /incomplete/);
  await assert.rejects(() => send(5), /exceeds/);
});

test("SRT follows the cumulative clock across blank shots and minute boundaries", () => {
  const blank = { durationSeconds: 15, subtitleText: "" };
  assert.equal(
    subtitles([blank, blank, blank, blank, ...shots]),
    "1\r\n00:01:00,000 --> 00:01:06,000\r\n灯 Light 0\r\n\r\n2\r\n00:01:06,000 --> 00:01:14,000\r\n灯 Light 1",
  );
});
