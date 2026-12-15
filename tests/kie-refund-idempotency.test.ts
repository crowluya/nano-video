import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { GEMINI_OMNI_MODEL_ID as modelId } from "../config/models";

// Run against a local scratch database initialized with drizzle-kit push.
// The mocked session and fetch prevent external authentication or generation.
test(
  "Kie submission and settlement",
  { skip: !process.env.VIDEO_TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.VIDEO_TEST_DATABASE_URL!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
        /^\/(omni_|test_)/.test(url.pathname),
    );
    process.env.DATABASE_URL = url.href;
    process.env.KIE_API_KEY = "mock";
    process.env.KIE_WEBHOOK_HMAC_KEY = "test-key";
    process.env.NEXT_PUBLIC_SITE_URL = "https://site.example";
    const id = randomUUID();
    let current: string | null = id;
    function mockModule(path: string, exports: object) {
      const filename = require.resolve(path);
      require.cache[filename] = { loaded: true, exports } as NodeModule;
    }
    mockModule("../lib/auth/server", {
      getSession: async () => (current ? { user: { id: current } } : null),
    });
    const actions: string[] = [];
    mockModule("../actions/usage/activity-logs", {
      createActivityLog: async ({ action }: { action: string }) => {
        actions.push(action);
      },
    });
    const { db } = await import("../lib/db");
    const { user, usage, creditLogs, activityLogs } = await import(
      "../lib/db/schema"
    );
    const credits = await import("../lib/kie/credits");
    let failRefund = false;
    mockModule("../lib/kie/credits", {
      ...credits,
      refundKieCredits: async (
        ...args: Parameters<typeof credits.refundKieCredits>
      ) => {
        if (failRefund) throw new Error("Simulated refund outage");
        return credits.refundKieCredits(...args);
      },
    });
    const { POST } = await import("../app/api/generation/video/route");
    const { GET } = await import("../app/api/kie/status/route");
    const { POST: callback } = await import("../app/api/kie/callback/route");
    const { refundKieCredits } = await import("../lib/kie/credits");
    let taskId = randomUUID();
    let state = "waiting",
      creates = 0,
      reads = 0,
      mismatch = false,
      reject = false;
    const calls: Record<string, unknown>[] = [];
    t.mock.method(
      globalThis,
      "fetch",
      async (path: string, init: RequestInit) => {
        if (path.includes("file-base64-upload")) {
          return Response.json({
            code: 200,
            data: { downloadUrl: "https://cdn.example/input.png" },
          });
        }
        if (init.method === "POST") {
          creates++;
          calls.push(JSON.parse(String(init.body)));
          return Response.json(
            reject
              ? { code: 400, msg: "rejected" }
              : { code: 200, data: { taskId } },
          );
        }
        reads++;
        if (path.includes("/veo/record-info"))
          return Response.json({
            code: 200,
            data: {
              successFlag: 1,
              response: { resultUrls: ["https://cdn.example/veo.mp4"] },
            },
          });
        return Response.json({
          code: 200,
          data: {
            taskId: mismatch ? randomUUID() : taskId,
            state,
            resultJson: JSON.stringify({
              result_urls: ["https://cdn.example/result.mp4"],
            }),
          },
        });
      },
    );
    const submit = (extra: object = {}, key = randomUUID()) =>
      POST(
        new Request("https://site.example/api/generation/video", {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({ prompt: "pan", modelId, ...extra }),
        }),
      );
    const poll = () =>
      GET(
        new Request(
          "https://site.example/api/kie/status?type=video&modelId=veo3_fast&taskId=" +
            taskId,
        ),
      );
    const hook = (offset = 0, invalid = false) => {
      const timestamp = String(Math.floor(Date.now() / 1000) + offset);
      const signature = createHmac("sha256", "test-key")
        .update(taskId + "." + timestamp)
        .digest("base64");
      return callback(
        new Request("https://site.example/api/kie/callback", {
          method: "POST",
          headers: {
            "X-Webhook-Timestamp": timestamp,
            "X-Webhook-Signature": invalid ? "bad" : signature,
          },
          body: JSON.stringify({ data: { taskId, state: "fail" } }),
        }),
      );
    };
    const logs = () =>
      db.select().from(creditLogs).where(eq(creditLogs.userId, id));
    const balance = async () => {
      const [u] = await db.select().from(usage).where(eq(usage.userId, id));
      return [u.subscriptionCreditsBalance, u.oneTimeCreditsBalance];
    };
    try {
      await db.insert(user).values({ id, email: id + "@example.invalid" });
      await db.insert(usage).values({
        userId: id,
        subscriptionCreditsBalance: 30,
        oneTimeCreditsBalance: 170,
      });
      await t.test(
        "invalid or unaffordable requests never charge",
        async () => {
          assert.equal(
            (await submit({ generationType: "IMAGE_2_VIDEO" })).status,
            400,
          );
          assert.equal(
            (await submit({ duration: "10", resolution: "4k" })).status,
            400,
          );
          assert.equal(
            (await submit({ prompt: "a".repeat(3145728) })).status,
            413,
          );
          assert.equal((await logs()).length, 0);
          assert.equal(creates, 0);
        },
      );
      await t.test("duplicate requests produce one upstream job", async () => {
        const key = randomUUID();
        const results = await Promise.all(
          Array.from({ length: 6 }, () => submit({}, key)),
        );
        assert.equal(results.filter((r) => r.ok).length, 1);
        assert.equal(creates, 1);
        assert.deepEqual(calls[0], {
          model: modelId,
          callBackUrl: "https://site.example/api/kie/callback",
          input: {
            prompt: "pan",
            duration: 8,
            resolution: "720p",
            aspect_ratio: "16:9",
          },
        });
        assert.deepEqual(await balance(), [0, 100]);
      });
      await t.test(
        "ownership, HMAC, timestamp and untrusted failure body",
        async () => {
          current = randomUUID();
          assert.equal((await poll()).status, 404);
          current = null;
          await hook(-600);
          await hook(0, true);
          assert.equal(reads, 0);
          await hook();
          assert.equal(reads, 3);
          assert.equal((await logs()).length, 1);
          current = id;
        },
      );
      await t.test(
        "concurrent callback and poll restore exact split once",
        async () => {
          state = "fail";
          const results = await Promise.all(
            Array.from({ length: 10 }, (_, i) => (i % 2 ? hook() : poll())),
          );
          assert.ok(results.every((r) => r.ok));
          assert.deepEqual(await balance(), [30, 170]);
          assert.equal((await logs()).length, 2);
          assert.equal(
            (
              await db
                .select()
                .from(activityLogs)
                .where(eq(activityLogs.userId, id))
            ).length,
            1,
          );
        },
      );
      await t.test(
        "Omni 1.2 sends integer seconds and charges the exact selected duration",
        async () => {
          const before = await balance();
          taskId = randomUUID();
          const result = await submit({ duration: "15", resolution: "360p" });
          assert.equal((await result.json()).data.creditsUsed, 94);
          assert.deepEqual(await balance(), [0, 106]);
          assert.deepEqual(calls.at(-1)?.input, {
            prompt: "pan",
            duration: 15,
            resolution: "360p",
            aspect_ratio: "16:9",
          });
          state = "fail";
          await Promise.all([poll(), hook()]);
          assert.deepEqual(await balance(), before);
        },
      );
      await t.test(
        "Reject retired models, settle historical callbacks",
        async () => {
          for (const legacy of [
            "veo-3.1-fast",
            "sora-2-text-to-video",
            "google/gemini-omni-flash-1-1",
          ]) {
            await db
              .update(usage)
              .set({ oneTimeCreditsBalance: 170 })
              .where(eq(usage.userId, id));
            taskId = randomUUID();
            state = "success";
            const before = await balance();
            const requests = creates;
            const response = await submit(
              !legacy.startsWith("sora")
                ? { modelId: legacy, aspectRatio: "9:16" }
                : { modelId: legacy, n_frames: "10" },
            );
            assert.equal(response.status, 400);
            assert.deepEqual(await balance(), before);
            assert.equal(creates, requests);
            // Seed a historical debit and mapping without opening the retired POST path.
            const debit = await credits.deductKieCredits(
              "video",
              legacy,
              "historical",
            );
            assert.ok(debit.success);
            const { taskCreditMappings } = await import("../lib/db/schema");
            await db
              .insert(taskCreditMappings)
              .values({ taskId, userId: id, creditLogId: debit.logId! });
            await Promise.all([hook(), hook()]);
            const body = await (await poll()).json();
            assert.equal(body.data.status, "success");
            assert.deepEqual(body.data.resultUrls, [
              legacy.startsWith("veo")
                ? "https://cdn.example/veo.mp4"
                : "https://cdn.example/result.mp4",
            ]);
            assert.equal(
              (
                await db
                  .select()
                  .from(activityLogs)
                  .where(eq(activityLogs.resourceId, taskId))
              ).length,
              1,
            );
          }
        },
      );
      await t.test(
        "rejected submissions restore welcome balance once",
        async () => {
          await db
            .update(usage)
            .set({ subscriptionCreditsBalance: 0, oneTimeCreditsBalance: 100 })
            .where(eq(usage.userId, id));
          reject = true;
          assert.equal((await submit()).status, 500);
          const [log] = (await logs()).filter(
            (l) => l.amount === -100 && l.oneTimeBalanceAfter === 0,
          );
          assert.ok(log);
          await Promise.all([
            refundKieCredits(100, "retry", log.id),
            refundKieCredits(100, "retry", log.id),
          ]);
          assert.deepEqual(await balance(), [0, 100]);
        },
      );
      await t.test(
        "refund exception preserves failure activity and JSON",
        async (t) => {
          reject = true;
          failRefund = true;
          const errors = t.mock.method(console, "error", () => {});
          const before = actions.length;
          const result = await submit();
          assert.equal(result.status, 500);
          assert.equal((await result.json()).error, "Failed to generate video");
          assert.deepEqual(actions.slice(before), ["video_generation_failed"]);
          const critical = errors.mock.calls.find(
            ({ arguments: args }) =>
              args[0] === "CRITICAL video refund failure",
          );
          assert.equal(critical?.arguments[1].userId, id);
          assert.ok(critical?.arguments[1].logId);
          assert.match(
            critical?.arguments[2].message,
            /Simulated refund outage/,
          );
        },
      );
      await t.test("missing R2 bucket returns JSON", async () => {
        process.env.R2_PUBLIC_URL = "https://cdn.example.com";
        delete process.env.R2_BUCKET_NAME;
        mockModule("../lib/upstash", { getRateLimiter: () => null });
        const { POST: prepare } = await import(
          "../app/api/generation/upload-url/route"
        );
        const result = await prepare(
          new Request("https://site.example/api/generation/upload-url", {
            method: "POST",
            body: JSON.stringify({ contentType: "image/png", size: 128 }),
          }),
        );
        assert.equal(result.status, 500);
        assert.equal(
          (await result.json()).error,
          "Failed to prepare image upload",
        );
      });
      await t.test(
        "signup grants one draft, failure restores it once and login never refills it",
        async () => {
          mockModule("../actions/resend", { sendEmail: async () => {} });
          mockModule("next/headers", { cookies: async () => new Map() });
          const { auth } = await import("../lib/auth");
          const context = await auth.$context;
          const { internalAdapter } = context;
          const request = { context, headers: new Headers() } as Parameters<
            typeof internalAdapter.createSession
          >[1];
          const trial = await internalAdapter.createUser({
            email: randomUUID() + "@example.invalid",
            name: "Trial",
            emailVerified: true,
          });
          current = trial.id;
          reject = failRefund = false;
          const draft = { duration: "4", resolution: "360p" };
          const check = async (expected: number) => {
            const [row] = await db
              .select()
              .from(usage)
              .where(eq(usage.userId, trial.id));
            assert.equal(row.oneTimeCreditsBalance, expected);
            assert.equal(row.subscriptionCreditsBalance, 0);
            const entries = await db
              .select()
              .from(creditLogs)
              .where(eq(creditLogs.userId, trial.id));
            assert.deepEqual(
              entries
                .filter((e) => e.type === "welcome_bonus")
                .map((e) => e.amount),
              [25],
            );
          };
          try {
            await internalAdapter.createSession(trial.id, request);
            await check(25);
            taskId = randomUUID();
            state = "fail";
            assert.ok((await submit(draft)).ok);
            await check(0);
            await Promise.all([hook(), poll(), hook()]);
            await check(25);
            taskId = randomUUID();
            state = "success";
            assert.ok((await submit(draft)).ok);
            assert.equal((await (await poll()).json()).data.status, "success");
            await check(0);
            await internalAdapter.createSession(trial.id, request);
            await check(0);
            const before = creates;
            assert.equal((await submit(draft)).status, 400);
            assert.equal(creates, before);
          } finally {
            current = id;
            await db.delete(user).where(eq(user.id, trial.id));
          }
        },
      );
      await t.test(
        "Nano Banana debits, editing and concurrent settlement across both APIs",
        async (t) => {
          const { POST: generate } = await import(
            "../app/api/generation/image/route"
          );
          const { POST: dashboard } = await import(
            "../app/api/kie/image/route"
          );
          const { POST: imageStatus } = await import(
            "../app/api/generation/image/status/route"
          );
          const modelId = "nano-banana-3";
          const request = (body: object) =>
            new Request("https://site.example", {
              method: "POST",
              body: JSON.stringify(body),
            });
          const image = (extra: object, post = generate) =>
            post(request({ modelId, prompt: "product", ...extra }));
          const status = (model = modelId) =>
            imageStatus(request({ taskId, modelId: model }));
          const dashboardStatus = (model = modelId) =>
            GET(
              new Request(
                "https://site.example/api/kie/status?type=image&modelId=" +
                  model +
                  "&taskId=" +
                  taskId,
              ),
            );
          await db
            .update(usage)
            .set({ subscriptionCreditsBalance: 10, oneTimeCreditsBalance: 50 })
            .where(eq(usage.userId, id));
          const before = creates;
          for (const post of [generate, dashboard]) {
            for (const invalid of [
              { modelId: "google/nano-banana" },
              { modelId: "nano-banana-pro", resolution: "8K" },
              { modelId: "midjourney" },
              { modelId: "flux-kontext-pro" },
              { modelId: "flux-kontext-max" },
              { resolution: "8k" },
              { creditsUsed: 1 },
              { generationType: "image-to-image" },
            ])
              assert.equal((await image(invalid, post)).status, 400);
          }
          assert.equal(creates, before);
          reject = failRefund = false;
          taskId = randomUUID();
          const key = randomUUID();
          const keyed = (post: typeof generate) => {
            const req = request({ modelId, prompt: "product" });
            req.headers.set("Idempotency-Key", key);
            return post(req);
          };
          const responses = await Promise.all([
            keyed(generate),
            keyed(dashboard),
          ]);
          assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
          assert.equal(creates, before + 1);
          assert.deepEqual(await balance(), [0, 45]);
          await t.test(
            "a different upstream task cannot settle this debit",
            async () => {
              mismatch = true;
              state = "fail";
              try {
                const { refreshImage } = await import(
                  "../lib/kie/image-status"
                );
                await assert.rejects(
                  refreshImage(taskId, id, modelId),
                  /Mismatched job/,
                );
                assert.deepEqual(await balance(), [0, 45]);
              } finally {
                mismatch = false;
              }
            },
          );
          await t.test(
            "a reused upstream ID refunds only the conflicting video debit",
            async () => {
              assert.equal(
                (await submit({ resolution: "360p", duration: "4" })).status,
                500,
              );
              assert.deepEqual(await balance(), [0, 45]);
            },
          );
          const { recordTask } = await import("../lib/ai/task-store");
          const { taskCreditMappings } = await import("../lib/db/schema");
          const [mapping] = await db
            .select()
            .from(taskCreditMappings)
            .where(eq(taskCreditMappings.taskId, taskId));
          await recordTask({
            userId: id,
            taskId,
            creditLogId: mapping.creditLogId,
          });
          await assert.rejects(
            recordTask({ userId: id, taskId, creditLogId: randomUUID() }),
            /Conflicting task mapping/,
          );
          state = "fail";
          await hook();
          assert.deepEqual(await balance(), [10, 50]);
          state = "fail";
          for (const [resolution, cost] of [
            ["1K", 15],
            ["2K", 15],
            ["4K", 30],
            ["8K", 60],
          ] as const) {
            taskId = randomUUID();
            const result = await image({ resolution }, dashboard);
            assert.equal((await result.json()).data.creditsUsed, cost);
            assert.deepEqual(await balance(), [0, 60 - cost]);
            assert.deepEqual(calls.at(-1)?.input, {
              prompt: "product",
              aspect_ratio: "1:1",
              resolution,
              output_format: "png",
            });
            await Promise.all([status(), dashboardStatus(), hook(), hook()]);
            assert.deepEqual(await balance(), [10, 50]);
          }
          taskId = randomUUID();
          reject = true;
          assert.equal((await image({ resolution: "8K" })).status, 500);
          assert.deepEqual(await balance(), [10, 50]);
          reject = false;
          state = "success";
          const edit = await image({
            generationType: "image-to-image",
            images: ["data:image/png;base64,YQ=="],
          });
          assert.equal((await edit.json()).data.creditsUsed, 15);
          assert.equal(calls.at(-1)?.model, modelId);
          assert.deepEqual(calls.at(-1)?.input, {
            prompt: "product",
            aspect_ratio: "1:1",
            resolution: "2K",
            output_format: "png",
            image_input: ["https://cdn.example/input.png"],
          });
          assert.equal(
            (await (await status()).json()).data.status,
            "completed",
          );
          state = "fail";
          await dashboardStatus();
          assert.deepEqual(await balance(), [0, 45]);
          assert.equal((await image({ resolution: "8K" })).status, 400);
          await db
            .update(usage)
            .set({ oneTimeCreditsBalance: 25 })
            .where(eq(usage.userId, id));
          taskId = randomUUID();
          const attempts = await Promise.all([image({}), image({}, dashboard)]);
          assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400]);
          assert.deepEqual(await balance(), [0, 10]);

          await t.test(
            "Pro charges the selected resolution and reconciles both APIs and callbacks once",
            async () => {
              const pro = "nano-banana-pro";
              const before = creates;
              assert.equal((await image({ modelId: pro })).status, 400);
              assert.equal(creates, before);
              await db
                .update(usage)
                .set({
                  subscriptionCreditsBalance: 25,
                  oneTimeCreditsBalance: 55,
                })
                .where(eq(usage.userId, id));
              for (const [resolution, cost] of [
                ["1K", 60],
                ["2K", 60],
                ["4K", 80],
              ] as const) {
                taskId = randomUUID();
                const response = await image(
                  { modelId: pro, resolution },
                  dashboard,
                );
                assert.equal((await response.json()).data.creditsUsed, cost);
                assert.equal(calls.at(-1)?.model, pro);
                assert.deepEqual(await balance(), [0, 80 - cost]);
                assert.equal((await status()).status, 404);
                assert.equal((await dashboardStatus()).status, 404);
                state = "fail";
                if (resolution === "1K") await hook();
                else
                  await Promise.all([
                    status(pro),
                    dashboardStatus(pro),
                    hook(),
                    hook(),
                  ]);
                assert.deepEqual(await balance(), [25, 55]);
              }
              taskId = randomUUID();
              state = "success";
              const edit = await image({
                modelId: pro,
                generationType: "image-to-image",
                images: ["data:image/png;base64,YQ=="],
              });
              assert.equal((await edit.json()).data.creditsUsed, 60);
              assert.deepEqual(calls.at(-1), {
                model: pro,
                callBackUrl: "https://site.example/api/kie/callback",
                input: {
                  prompt: "product",
                  aspect_ratio: "1:1",
                  resolution: "2K",
                  output_format: "png",
                  image_input: ["https://cdn.example/input.png"],
                },
              });
              assert.equal(
                (await (await status(pro)).json()).data.status,
                "completed",
              );
              state = "fail";
              await hook();
              assert.deepEqual(await balance(), [0, 20]);
            },
          );
        },
      );
    } finally {
      await db.delete(user).where(eq(user.id, id));
      await db.$client.end();
    }
  },
);
