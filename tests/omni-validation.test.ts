import { test } from "node:test";
import assert from "node:assert/strict";
import { omniInput, videoSchema, validImage } from "../lib/kie/omni";
import { GEMINI_OMNI_MODEL_ID as modelId } from "../config/models";
import { videoBody, uploadImage } from "../components/video-generation/upload";
import { isValidVideoImage } from "../config/video-images";

test("image selection checks MIME and size before preview", () => {
  for (const type of ["image/png", "image/jpeg", "image/webp"]) {
    assert.equal(isValidVideoImage({ type, size: 10485760 }), true);
    assert.equal(isValidVideoImage({ type, size: 10485761 }), false);
    assert.equal(isValidVideoImage({ type, size: 0 }), false);
  }
  for (const type of ["image/gif", "image/svg+xml", "image/avif", ""]) {
    assert.equal(isValidVideoImage({ type, size: 100 }), false);
  }
});

const params = {
  prompt: "pan",
  aspect_ratio: "9:16",
  resolution: "4k",
  duration: 10,
} as const;
test("four mutually exclusive modes", () => {
  assert.deepEqual(omniInput("TEXT_2_VIDEO", [], params), params);
  assert.deepEqual(omniInput("IMAGE_2_VIDEO", ["a"], params), {
    ...params,
    first_frame_url: "a",
  });
  assert.deepEqual(
    omniInput("FIRST_AND_LAST_FRAMES_2_VIDEO", ["a", "b"], params),
    { ...params, first_frame_url: "a", last_frame_url: "b" },
  );
  for (const n of [0, 1, 6, 7]) {
    const urls = Array(n).fill("a");
    const build = () => omniInput("REFERENCE_2_VIDEO", urls, params);
    if (n === 0 || n === 7) assert.throws(build);
    else assert.deepEqual(build(), { ...params, image_urls: urls });
  }
});
test("reject malformed inputs and foreign URLs", () => {
  const parse = (input: object) =>
    videoSchema("me").safeParse({ modelId, prompt: "pan", ...input }).success;
  process.env.R2_PUBLIC_URL = "https://cdn.example.com";
  const url =
    "https://cdn.example.com/video-inputs/me/" + crypto.randomUUID() + ".png";
  assert.ok(validImage(url, "me"));
  assert.ok(parse({ imageUrls: [url] }));
  for (const input of [
    { last_frame_url: url },
    { image_urls: [url], first_frame_url: url },
    { images: [], imageUrls: [url] },
    { duration: 8 },
    { resolution: "4K" },
    { prompt: "a".repeat(20001) },
    { imageUrls: [url.replace("me/", "you/")] },
    { imageUrl: url.replace(".com", ".com.evil") },
    { generationType: "FIRST_AND_LAST_FRAMES_2_VIDEO", imageUrls: [url] },
    {
      modelId: "veo-3.1-fast",
      generationType: "REFERENCE_2_VIDEO",
      aspectRatio: "9:16",
      imageUrls: [url],
    },
  ])
    assert.equal(parse(input), false);
  assert.throws(() => videoBody({ images: ["a".repeat(3 * 1024 * 1024)] }));
});
test("six 10 MB images PUT separately", async (t) => {
  let puts = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/generation/upload-url")
      return Response.json({
        data: {
          presignedUrl: "https://storage.example/",
          publicObjectUrl: "https://cdn.example/" + crypto.randomUUID(),
        },
      });
    assert.equal(init.method, "PUT");
    assert.equal((init.body as Blob).size, 10485760);
    puts++;
    return new Response();
  });
  const file = new Blob([new Uint8Array(10485760)], { type: "image/jpeg" });
  const imageUrls = await Promise.all(
    Array.from({ length: 6 }, () => uploadImage(file)),
  );
  assert.equal(puts, 6);
  assert.ok(videoBody({ imageUrls }).length < 2048);
});

test("R2 signature binds file length and type", async () => {
  Object.assign(process.env, {
    R2_BUCKET_NAME: "video-test",
    R2_ACCOUNT_ID: "demo",
    R2_PUBLIC_URL: "https://cdn.example.com",
    R2_ACCESS_KEY_ID: "mock",
    R2_SECRET_ACCESS_KEY: "mock",
  });
  const { createPresignedUploadUrl } = await import("../lib/cloudflare/r2");
  const key = "video-inputs/me/" + crypto.randomUUID() + ".jpeg";
  const signed = await createPresignedUploadUrl({
    key,
    contentType: "image/jpeg",
    contentLength: 10485760,
    expiresIn: 300,
  });
  assert.ok(validImage(signed.publicObjectUrl, "me"));
  const params = new URL(signed.presignedUrl).searchParams;
  assert.equal(params.has("x-amz-checksum-crc32"), false);
  assert.equal(params.has("x-amz-sdk-checksum-algorithm"), false);
  assert.equal(
    params.get("X-Amz-SignedHeaders"),
    "content-length;content-type;host",
  );
});

test("generated still is re-uploaded and valid only for the signed owner", async (t) => {
  const { uploadGeneratedStill } = await import(
    "../components/video-generation/upload"
  );
  const src = "https://provider.example/still.png";
  process.env.R2_PUBLIC_URL = "https://cdn.example.com";
  const url =
    process.env.R2_PUBLIC_URL +
    "/video-inputs/me/" +
    crypto.randomUUID() +
    ".png";
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, options: RequestInit) => {
      calls.push(path);
      if (path === src) {
        assert.equal(options.credentials, "omit");
        return new Response("png", {
          headers: { "content-type": "image/png" },
        });
      }
      if (path === "/api/generation/upload-url") {
        assert.deepEqual(JSON.parse(String(options.body)), {
          size: 3,
          contentType: "image/png",
        });
        return Response.json({
          data: {
            presignedUrl: "https://storage.example/put",
            publicObjectUrl: url,
          },
        });
      }
      assert.equal(options.method, "PUT");
      return new Response();
    },
  );
  const result = await uploadGeneratedStill(src);
  assert.deepEqual(calls, [
    src,
    "/api/generation/upload-url",
    "https://storage.example/put",
  ]);
  assert.ok(validImage(result, "me"));
  assert.equal(validImage(result, "other"), false);
  await assert.rejects(uploadGeneratedStill("http://example.invalid"));
});

test("Omni 1.2 bounds paired frames separately, including inferred modes", () => {
  const schema = videoSchema("me");
  const parse = (duration: string, count: number, generationType?: string) =>
    schema.safeParse({
      modelId,
      prompt: "pan",
      duration,
      images: Array(count).fill("data:image/png;base64,YQ=="),
      generationType,
    }).success;
  for (let i = 2; i <= 16; i++) {
    const valid = i >= 3 && i <= 15;
    for (const n of [0, 1, 6]) assert.equal(parse(String(i), n), valid);
    assert.equal(parse(String(i), 2, "REFERENCE_2_VIDEO"), valid);
    assert.equal(parse(String(i), 2), valid && i <= 10);
    assert.equal(
      parse(String(i), 2, "FIRST_AND_LAST_FRAMES_2_VIDEO"),
      valid && i <= 10,
    );
  }
  assert.equal(parse("8", 7), false);
  assert.equal(
    schema.safeParse({ modelId: "google/gemini-omni-flash-1-1", prompt: "pan" })
      .success,
    false,
  );
});

test("Nano Banana Pro supports up to eight references and excludes 8K", async () => {
  const { imageSchema } = await import("../lib/kie/image");
  const { calculateImageCredits } = await import("../config/image");
  const modelId = "nano-banana-pro";
  const parse = (count: number, resolution = "2K") =>
    imageSchema.safeParse({
      modelId,
      prompt: "edit",
      resolution,
      generationType: "image-to-image",
      images: Array(count).fill("data:image/png;base64,YQ=="),
    }).success;
  assert.ok(parse(8));
  assert.ok(!parse(9));
  assert.ok(!parse(1, "8K"));
  assert.equal(calculateImageCredits(modelId), 60);
  assert.equal(calculateImageCredits(modelId, "1K"), 60);
  assert.equal(calculateImageCredits(modelId, "4K"), 80);
  assert.throws(() => calculateImageCredits(modelId, "8K"));
  assert.throws(() => calculateImageCredits("constructor", "2K"));
});
