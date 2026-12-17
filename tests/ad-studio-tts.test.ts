import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import {
  defaults,
  editShot,
  selected,
  selectedVoiceover,
  needsVoiceover,
  voiceFingerprint,
  timeline,
  VOICE_PRESETS,
  type Voice,
  type ExportProgress,
} from "../lib/ad-studio/model";
import { normalizePlan } from "../lib/ad-studio/planner";
import { decodeMp3 } from "../lib/ad-studio/providers/audio";
import {
  boundedBody,
  persistSpeech,
} from "../lib/ad-studio/providers/r2-persist";
import {
  speechInput,
  submitSpeech,
  speechStatus,
} from "../lib/ad-studio/providers/fal-tts";
import {
  prepareSequence,
  preparedInput,
} from "../lib/ad-studio/providers/fal-compose";
import type { AdJob, AdProject } from "../lib/db/schema";

const voice = "en_female_warm";
function fixture() {
  const shots = [4, 4, 7].map((durationSeconds, i) => {
    const s = editShot({
      shotId: crypto.randomUUID(),
      prompt: "Pan",
      subtitleText: "Light",
      voiceoverText: i === 1 ? "Short line" : "",
      durationSeconds,
    });
    s.selectedAssetId = crypto.randomUUID();
    s.versions.push({
      id: s.selectedAssetId,
      url: "https://example.org/test.mp4",
      fingerprint: s.fingerprint,
    });
    if (i === 1) {
      s.selectedVoiceoverId = crypto.randomUUID();
      s.voiceoverVersions = [
        {
          id: s.selectedVoiceoverId,
          url: "https://example.org/test.mp3",
          durationMs: 10000,
          fingerprint: voiceFingerprint(s, voice)!,
        },
      ];
    }
    return s;
  });
  return {
    shots,
    id: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    title: "Lamp",
    resolution: "360p",
    aspectRatio: "9:16",
    language: "English",
    targetDurationSeconds: 15,
    endCardSeconds: 0,
    timeline: { ...defaults, voice },
    product: {
      images: ["https://example.org/p.jpg"],
      price: "$19",
      cta: "Buy",
      features: "",
      brand: "",
    },
  } as AdProject;
}
test("TC-TTS-01 voice and video selections are independent", () => {
  const s = fixture().shots[1];
  const changed = editShot({ ...s, voiceoverText: "Something else" }, s);
  assert.ok(selected(changed));
  assert.equal(changed.stale, false);
  assert.ok(needsVoiceover(changed, voice));
  assert.ok(needsVoiceover(s, "zh_male_steady"));
  assert.ok(selected(s));
  assert.ok(
    selectedVoiceover(
      editShot(
        { ...s, prompt: "New camera", voiceoverText: " Short line " },
        s,
      ),
      voice,
    ),
  );
  assert.ok(!needsVoiceover(s, "off") && !selectedVoiceover(s, "off"));
  assert.ok(!needsVoiceover({ ...s, voiceoverText: "   " }, voice));
  assert.throws(
    () => editShot({ ...s, selectedVoiceoverId: crypto.randomUUID() }, s),
    /Unknown voiceover/,
  );
});
test("TC-TTS-02 legacy projects start silent", () => {
  const old = timeline.parse({ music: "pulse", captions: true, safe: true });
  assert.equal(old.voice, "off");
  assert.equal(
    editShot({
      shotId: crypto.randomUUID(),
      durationSeconds: 4,
      prompt: "Pan",
      subtitleText: "",
    }).voiceoverText,
    "",
  );
});
test("TC-TTS-03 planned speech rejects unauthorized commercial claims", () => {
  for (const text of [
    "$1",
    "99% off",
    "FDA approved",
    "认证",
    "打5折",
    "$19",
  ]) {
    const s = normalizePlan(fixture(), {
      appearance: "",
      shots: [
        {
          durationSeconds: 15,
          subtitleText: "",
          prompt: "Pan",
          voiceoverText: text,
        },
      ],
    }).shots[0];
    assert.equal(s.voiceoverText, text === "$19" ? text : "");
  }
});
test("TC-TTS-04 variants preserve history except the new opening", async () => {
  process.env.DATABASE_URL = "postgres://localhost/test_unused";
  const { variant } = await import("../lib/ad-studio/projects");
  const p = fixture();
  p.shots[0] = { ...structuredClone(p.shots[1]), shotId: crypto.randomUUID() };
  const copy = variant(p, false);
  assert.deepEqual(copy.shots, p.shots);
  assert.ok(copy.shots.every((s) => selected(s) && !needsVoiceover(s, voice)));
  const opening = variant(p, true);
  assert.equal(opening.shots[0].voiceoverText, "Short line");
  assert.equal(opening.shots[0].voiceoverVersions?.length, 0);
  assert.equal(opening.shots[0].versions.length, 0);
  assert.deepEqual(opening.shots.slice(1), p.shots.slice(1));
});
const sample = () => readFile("public/ads/dawn.mp3");
const download = async () => {
  const data = await sample();
  return {
    body: boundedBody(
      (async function* () {
        yield data;
      })(),
    ),
    size: data.length,
  };
};
test("TC-TTS-05 MP3 decoded duration and invalid data", async () => {
  assert.equal((await decodeMp3(await sample())).durationMs, 10000);
  await assert.rejects(decodeMp3(Buffer.from("bad data")), /MP3/);
  await assert.rejects(decodeMp3(await sample(), 2), /too long/);
});
test("TC-TTS-11 Fal payload, callback, status, duration and bounded R2 object", async (t) => {
  const p = fixture(),
    s = p.shots[1];
  const job = {
    id: crypto.randomUUID(),
    userId: p.userId,
    projectId: p.id,
    targetKey: "tts:" + s.shotId,
    kind: "shot_tts",
    input: { fingerprint: voiceFingerprint(s, voice) },
  } as AdJob;
  const mapped = new Set<string>();
  for (const preset of VOICE_PRESETS.slice(1) as Voice[]) {
    p.timeline.voice = preset;
    job.input.fingerprint = voiceFingerprint(s, preset);
    mapped.add(speechInput(job, p).voice_setting.voice_id);
  }
  assert.equal(mapped.size, 6);
  p.timeline.voice = voice;
  assert.throws(() => speechInput(job, p), /changed/);
  job.input.fingerprint = voiceFingerprint(s, voice);
  const callback = "https://example.org/hook?token=abc";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      const u = new URL(url);
      assert.equal(u.pathname, "/fal-ai/minimax/speech-02-turbo");
      assert.equal(u.searchParams.get("fal_webhook"), callback);
      const body = JSON.parse(String(init.body));
      assert.equal(body.voice_setting.voice_id, "English_Graceful_Lady");
      assert.equal(body.audio_setting.sample_rate, 24000);
      assert.equal(body.text, "Short line");
      return Response.json({ request_id: "one" });
    }
    assert.match(url, /minimax\/requests\/one/);
    return Response.json(
      url.endsWith("status")
        ? { status: "COMPLETED" }
        : { audio: { url: "https://example.org/s.mp3" }, duration_ms: 9950 },
    );
  });
  assert.equal(await submitSpeech(job, p, callback), "one");
  const result = await speechStatus("one");
  assert.deepEqual(result, {
    url: "https://example.org/s.mp3",
    durationMs: 9950,
  });
  const client = {
    send: async ({
      input,
    }: {
      input: { Key: string; ContentType: string; Body: Buffer };
    }) => {
      assert.equal(input.ContentType, "audio/mpeg");
      assert.equal(
        input.Key,
        `ad-studio/${p.userId}/${p.id}/${job.id}-voiceover.mp3`,
      );
      assert.deepEqual(input.Body, await sample());
    },
  } as unknown as Parameters<typeof persistSpeech>[4];
  process.env.R2_PUBLIC_URL = "https://r2.example.org";
  for (const ms of [undefined, 9950, 10050]) {
    const saved = await persistSpeech(job, result.url, ms, download, client);
    assert.equal(saved.durationMs, Math.max(ms ?? 0, 10000));
    assert.match(saved.url, /voiceover.mp3$/);
  }
  await assert.rejects(
    persistSpeech(
      job,
      result.url,
      1,
      async () => ({
        body: boundedBody(
          (async function* () {
            yield Buffer.alloc(25 * 1024 * 1024 + 1);
          })(),
        ),
        size: undefined,
      }),
      client,
    ),
    /exceeds/,
  );
});
test("TC-TTS-12 local and cloud mixes honor late start and hard cut with or without music", async () => {
  for (const mode of ["local", "cloud"] as const)
    for (const music of ["off", "pulse"] as const) {
      const p = fixture();
      p.timeline.music = music;
      const start: ExportProgress = {
        mode,
        clips: mode === "local" ? ["a", "b", "c"] : [],
        ready: false,
      };
      let bytes = Buffer.alloc(0) as Buffer;
      const done = await prepareSequence(
        p,
        async (name, data, type) => {
          assert.equal(type, mode === "cloud" ? "audio/wav" : "audio/mpeg");
          bytes = data;
          return name;
        },
        start,
        download,
      );
      const tracks = preparedInput(p, done).tracks;
      assert.equal(tracks.length, 2);
      assert.equal(tracks[1].keyframes.length, 1);
      assert.equal(tracks[1].keyframes[0].duration, 15000);
      const probe = execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-count_frames",
          "-show_entries",
          "stream=codec_type",
          "-of",
          "csv=p=0",
          "-",
        ],
        { input: bytes },
      );
      assert.match(probe.toString(), /audio/);
      const pcm = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          "-",
          "-ar",
          "8000",
          "-ac",
          "1",
          "-f",
          "s16le",
          "-",
        ],
        { input: bytes },
      );
      const rms = (a: number, b: number) => {
        let sum = 0;
        for (let i = a * 8000; i < b * 8000; i++)
          sum += pcm.readInt16LE(i * 2) ** 2;
        return Math.sqrt(sum / ((b - a) * 8000));
      };
      const speech = rms(5, 7),
        before = rms(1, 3),
        after = rms(9, 11);
      assert.ok(
        speech > 100 && speech > before * 2 && speech > after * 2,
        JSON.stringify({ mode, music, speech, before, after }),
      );
      if (music === "off") assert.ok(before < 1 && after < 1);
      else assert.ok(before > 10 && after > 10);
    }
});
test("Cloud end cards use the first clip's video clock, including tail metadata", async () => {
  const { cardVideo } = await import("../lib/ad-studio/providers/fal-compose");
  const { readClock, clipClock } = await import(
    "../lib/ad-studio/providers/mp4-clock"
  );
  for (const rate of [12288, 15360, 90000]) {
    const bytes = await cardVideo("Shop now", 360, 640, 1, rate);
    const reads: number[] = [];
    const clock = await readClock(async (offset) => {
      reads.push(offset);
      return offset === 0 ? bytes.subarray(0, 256) : bytes.subarray(offset);
    });
    assert.equal(clock, rate);
    assert.equal(reads.length, 2);
  }
  await assert.rejects(
    readClock(async () => Buffer.alloc(16)),
    /Invalid MP4/,
  );
  await assert.rejects(
    clipClock("https://untrusted.invalid/clip.mp4"),
    /Unknown clip/,
  );
});

test("Music-only cloud exports have one full-volume WAV ending at the exact cut", async () => {
  const p = fixture();
  p.timeline.voice = "off";
  const { pcm, rate } = await decodeMp3(await sample());
  assert.equal(rate, 24000);
  assert.equal(pcm.length, 10 * rate);
  const samples = 15 * rate;
  const uploads: string[] = [];
  const progress = await prepareSequence(
    p,
    async (name, data, type) => {
      uploads.push(name);
      assert.equal(type, "audio/wav");
      assert.equal(data.toString("ascii", 0, 4), "RIFF");
      assert.equal(data.readUInt32LE(24), rate);
      assert.equal(data.readUInt32LE(40), samples * 2);
      assert.equal(data.length, 44 + samples * 2);
      // Compare all 15 seconds with the original 10 second loop, including
      // its partial second repetition and a linear fade from 14 to 15 s.
      let peak = 0,
        error = 0;
      for (let n = 0; n < samples; n++) {
        const expected =
          pcm[n % pcm.length] * 32767 * Math.min(1, (samples - n) / rate);
        const actual = data.readInt16LE(44 + n * 2);
        error = Math.max(error, Math.abs(expected - actual));
        peak = Math.max(peak, Math.abs(actual));
      }
      assert.ok(peak > 1000);
      assert.ok(error <= 1, "maximum sample error " + error);
      assert.ok(Math.abs(data.readInt16LE(data.length - 2)) <= 1);
      return name;
    },
    { mode: "cloud", ready: false, clips: [] },
    async () => assert.fail("Unexpected voice download"),
  );
  assert.equal(progress.ready, true);
  assert.deepEqual(uploads, ["score.wav"]);
  assert.deepEqual(preparedInput(p, progress).tracks[1].keyframes, [
    { timestamp: 0, duration: 15000, url: "score.wav" },
  ]);
});

test("A cloud card alone completes immediately, and narration resumes from the card checkpoint", async () => {
  const p = fixture();
  p.timeline.music = "off";
  p.endCardSeconds = 2;
  p.targetDurationSeconds = 17;
  const start: ExportProgress = { mode: "cloud", ready: false, clips: [] };
  const uploads: string[] = [];
  const upload = async (name: string) => {
    uploads.push(name);
    return name;
  };
  let reads = 0;
  const clock = async () => {
    reads++;
    return 15360;
  };
  const noDownload = async () => assert.fail("Premature download");
  const only = await prepareSequence(
    { ...p, timeline: { ...p.timeline, voice: "off" } },
    upload,
    start,
    noDownload,
    clock,
  );
  assert.equal(only.ready, true);
  assert.equal(
    preparedInput({ ...p, timeline: { ...p.timeline, voice: "off" } }, only)
      .tracks.length,
    1,
  );
  const pending = await prepareSequence(p, upload, start, noDownload, clock);
  assert.equal(pending.ready, false);
  assert.equal(pending.clips.at(-1), "card.mp4");
  assert.deepEqual(uploads, ["card.mp4", "card.mp4"]);
  const result = await prepareSequence(
    p,
    upload,
    structuredClone(pending),
    download,
    clock,
  );
  assert.equal(reads, 2);
  assert.equal(result.ready, true);
  assert.deepEqual(result.clips, pending.clips);
  assert.deepEqual(uploads, ["card.mp4", "card.mp4", "score.wav"]);
  assert.equal(preparedInput(p, result).tracks[1].keyframes[0].duration, 17000);
});

test("MP4 zero-size boxes consume the remaining file without a spurious range read", async () => {
  const { readClock } = await import("../lib/ad-studio/providers/mp4-clock");
  const { cardVideo } = await import("../lib/ad-studio/providers/fal-compose");
  const bytes = await cardVideo("Demo", 360, 640, 1, 15360);
  const start = bytes.indexOf("moov") - 4;
  assert.ok(start > 0);
  const moov = bytes.subarray(start, start + bytes.readUInt32BE(start));
  moov.writeUInt32BE(0, 0);
  assert.equal(await readClock(async () => moov), 15360);
  let calls = 0;
  await assert.rejects(
    readClock(async () => {
      calls++;
      return Buffer.concat([Buffer.alloc(4), Buffer.from("mdat"), moov]);
    }),
    /Missing MP4 metadata/,
  );
  assert.equal(calls, 1);
});
