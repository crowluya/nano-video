import assert from "node:assert/strict";
import test from "node:test";
import { APIMartVideoClient, getAPIMartTaskId, parseAPIMartImage } from "../lib/apimart/video";

const base = "https://api.apimart.ai/v1";
const client = new APIMartVideoClient("test-key");
const image = parseAPIMartImage("data:image/png;base64,iVBORw0KGgo=");
const videoUrl = "https://media.example.test/video.mp4";

test("Veo uploads both frames, keeps their order and submits with server authentication", async (t) => {
  assert.ok(image);
  let uploads = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (input: URL | RequestInfo, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer test-key");
    if (input === `${base}/uploads/images?retention_days=3`) {
      assert.equal(init?.method, "POST");
      assert.equal(headers.has("content-type"), false);
      assert.ok(init?.body instanceof FormData);
      const file = init.body.get("file");
      assert.ok(file instanceof File);
      assert.equal(file.type, "image/png");
      return Response.json({ url: `https://media.example.test/frame-${++uploads}.png` });
    }
    assert.equal(input, `${base}/videos/generations`);
    assert.equal(headers.get("content-type"), "application/json");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      model: "veo3.1-fast",
      prompt: "Rotate the product",
      duration: 8,
      resolution: "720p",
      aspect_ratio: "9:16",
      generation_type: "frame",
      image_urls: ["https://media.example.test/frame-1.png", "https://media.example.test/frame-2.png"],
    });
    return Response.json({ code: 200, data: [{ task_id: "task_123", status: "submitted" }] });
  });

  const taskId = await client.generateVeoVideo({
    prompt: "Rotate the product", aspectRatio: "9:16", generationType: "frame", images: [image, image],
  });
  assert.equal(taskId, "apimart:task_123");
  assert.equal(getAPIMartTaskId(taskId), "task_123");
  assert.equal(getAPIMartTaskId("existing-kie-task"), undefined);
  assert.equal(fetch.mock.callCount(), 3);
});

test("Veo status reads the nested video URL and checks the task ID", async (t) => {
  let id = "task_123";
  t.mock.method(globalThis, "fetch", async (input: URL | RequestInfo, init?: RequestInit) => {
    assert.equal(input, `${base}/tasks/task_123`);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
    return Response.json({ code: 200, data: { id, status: "completed", result: { videos: [{ url: [videoUrl] }] } } });
  });

  assert.deepEqual(await client.getVideoStatus("task_123"), { status: "success", resultUrls: [videoUrl] });
  id = "task_different";
  await assert.rejects(client.getVideoStatus("task_123"), /different task ID/);
});

test("a throttled status query keeps polling and a cancelled task is terminal", async (t) => {
  let throttled = true;
  t.mock.method(globalThis, "fetch", async () => throttled
    ? new Response(null, { status: 429 })
    : Response.json({ code: 200, data: { id: "task_123", status: "cancelled" } }));

  assert.deepEqual(await client.getVideoStatus("task_123"), { status: "processing" });
  throttled = false;
  assert.equal((await client.getVideoStatus("task_123")).status, "failed");
});
