import { test } from "node:test";
import assert from "node:assert/strict";
import { omniInput, videoSchema, validImage } from "../lib/kie/omni";
import { GEMINI_OMNI_MODEL_ID as modelId } from "../config/models";
import { videoBody, uploadImage } from "../components/video-generation/upload";
const params = {
  prompt: "pan",
  aspect_ratio: "9:16",
  resolution: "4k",
  duration: "10",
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
  for (const n of [0, 1, 7, 8]) {
    const urls = Array(n).fill("a");
    const build = () => omniInput("REFERENCE_2_VIDEO", urls, params);
    if (n === 0 || n === 8) assert.throws(build);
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
test("seven 10 MB images PUT separately", async (t) => {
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
    Array.from({ length: 7 }, () => uploadImage(file)),
  );
  assert.equal(puts, 7);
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
  assert.equal(
    new URL(signed.presignedUrl).searchParams.get("X-Amz-SignedHeaders"),
    "content-length;content-type;host",
  );
});
