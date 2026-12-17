import test from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import type { Provider } from "../lib/ad-studio/reconcile";
import { defaults, editShot } from "../lib/ad-studio/model";

test(
  "Ad jobs in scratch PG",
  { skip: !process.env.VIDEO_TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.VIDEO_TEST_DATABASE_URL!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
        /^\/(omni_|test_)/.test(url.pathname),
    );
    process.env.DATABASE_URL = url.href;
    const { db } = await import("../lib/db");
    const { adProjects, adJobs, user, usage, creditLogs } = await import(
      "../lib/db/schema"
    );
    const { enqueue, projectFor } = await import("../lib/ad-studio/credits");
    const { advance, reconcile } = await import("../lib/ad-studio/reconcile");
    const { health, cron } = await import("../lib/ad-studio/cron");
    const uid = crypto.randomUUID(),
      other = crypto.randomUUID();
    let actor = other;
    const shots = Array.from({ length: 5 }, () =>
      editShot({
        shotId: crypto.randomUUID(),
        prompt: "coffee",
        durationSeconds: 4,
        subtitleText: "",
      }),
    );
    const shot = shots[0].shotId;
    await db
      .insert(user)
      .values([uid, other].map((id) => ({ id, email: id + "@example.test" })));
    t.after(async () => {
      await db.delete(user).where(sql`${user.id} in (${uid},${other})`);
      await db.$client.end();
    });
    await db.insert(usage).values({
      userId: uid,
      subscriptionCreditsBalance: 11,
      oneTimeCreditsBalance: 53,
    });
    const [p] = await db
      .insert(adProjects)
      .values({
        userId: uid,
        title: "coffee",
        resolution: "360p",
        targetDurationSeconds: 20,
        endCardSeconds: 0,
        language: "en",
        aspectRatio: "9:16",
        timeline: defaults,
        shots,
        product: {
          images: ["https://example.org/a.png"],
          brand: "",
          price: "",
          features: "",
          cta: "",
        },
      })
      .returning();
    const logs = () =>
      db.select().from(creditLogs).where(eq(creditLogs.userId, uid));
    const jobs = () =>
      db.select().from(adJobs).where(eq(adJobs.projectId, p.id));
    let calls = 0,
      fail = true;
    const provider: Provider = {
      submit: async () => {
        calls++;
        return crypto.randomUUID();
      },
      status: async () =>
        fail ? "failed" : { url: "https://provider.example/video" },
      persist: async () => "https://r2.example/video",
    };
    let id = "";
    await t.test("TC-06 10 simultaneous submissions", async () => {
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => enqueue(uid, p.id, shot, "same", 0)),
      );
      id = responses[0].ids[0];
      assert.equal((await jobs()).length, 1);
      assert.equal((await jobs())[0].creditsCharged, 32);
      assert.deepEqual(
        (await logs()).map((l) => l.amount),
        [-32],
      );
      await Promise.all(responses.map(() => advance(id, provider)));
      assert.equal(calls, 1);
    });
    await t.test("TC-08 original buckets, repeated failure", async () => {
      await Promise.all(Array.from({ length: 5 }, () => advance(id, provider)));
      await advance(id, provider);
      const [b] = await db.select().from(usage).where(eq(usage.userId, uid));
      assert.deepEqual(
        [b.subscriptionCreditsBalance, b.oneTimeCreditsBalance],
        [11, 53],
      );
      assert.deepEqual(
        (await logs()).map((l) => l.amount).sort((a, b) => a - b),
        [-32, 32],
      );
    });
    await t.test("TC-07 permanent key after terminal state", async () => {
      await db
        .update(adJobs)
        .set({ createdAt: new Date(0) })
        .where(eq(adJobs.id, id));
      assert.deepEqual((await enqueue(uid, p.id, shot, "same", 0)).ids, [id]);
      assert.equal((await logs()).length, 2);
    });
    await t.test("TC-10 stop at first unaffordable shot", async () => {
      const result = await enqueue(uid, p.id, "batch", "second", 0);
      assert.equal(result.ids.length, 2);
      assert.equal(result.insufficient.length, 3);
      assert.equal(
        (await logs()).reduce((a, b) => a + b.amount, 0),
        -64,
      );
      id = result.ids[0];
      await reconcile(provider, p.id);
    });
    await t.test("TC-11 owner checks", async () => {
      for (const call of [
        () => projectFor(db, other, p.id),
        () => enqueue(other, p.id, shot, "key", 0),
        () => enqueue(other, p.id, "export", "key", 0),
      ])
        await assert.rejects(call, { status: 404 });
    });
    await t.test(
      "TC-11 routes deny other owners including job status and mutations",
      async () => {
        require.cache[require.resolve("../lib/auth/server")] = {
          loaded: true,
          exports: { getSession: async () => ({ user: { id: actor } }) },
        } as NodeModule;
        const { GET: handle } = await import(
          "../app/api/ad-studio/[...path]/route"
        );
        const base = "projects/" + p.id;
        for (const [method, path] of [
          ["GET", base],
          ["PATCH", base],
          ["DELETE", base],
          ["POST", base + "/plan"],
          ["POST", base + "/generate-batch"],
          ["POST", base + "/generate-voiceover-batch"],
          ["POST", base + "/generate-keyframe-batch"],
          ["POST", base + "/shots/" + shot + "/keyframe"],
          ["POST", base + "/variant"],
          ["POST", base + "/shots/" + shot + "/voiceover"],
          ["POST", base + "/export"],
          ["POST", base + "/shots/" + shot + "/generate"],
          ["GET", "jobs/" + id],
        ]) {
          const res = await handle(
            new Request("http://localhost/api/ad-studio/" + path, {
              method,
              headers: { "Idempotency-Key": crypto.randomUUID() },
              body:
                method === "GET" ? undefined : JSON.stringify({ revision: 0 }),
            }),
            { params: Promise.resolve({ path: path.split("/") }) },
          );
          assert.equal(res.status, 404, method + " " + path);
        }
      },
    );
    await t.test(
      "V2 image import and uploads report unconfigured storage before fetching",
      async (t) => {
        const { POST } = await import("../app/api/ad-studio/[...path]/route");
        const old = process.env.R2_PUBLIC_URL;
        t.after(() => {
          if (old === undefined) delete process.env.R2_PUBLIC_URL;
          else process.env.R2_PUBLIC_URL = old;
        });
        for (const value of ["", "http://cdn.example", "https://"]) {
          process.env.R2_PUBLIC_URL = value;
          for (const resource of ["import-images", "upload-url"]) {
            const response = await POST(
              new Request("http://localhost/api/ad-studio/" + resource, {
                method: "POST",
                body: JSON.stringify({
                  projectId: crypto.randomUUID(),
                  images: ["https://127.0.0.1/no.jpg"],
                  contentType: "image/jpeg",
                  size: 100,
                }),
              }),
              { params: Promise.resolve({ path: [resource] }) },
            );
            assert.equal(response.status, 503);
            assert.deepEqual(await response.json(), {
              error: "Storage not configured",
            });
          }
        }
      },
    );
    await t.test("TC-12 cron auth and settle", async () => {
      process.env.CRON_SECRET = crypto.randomUUID();
      assert.deepEqual(await health().json(), { ok: true, status: "healthy" });
      const { GET } = await import("../app/api/cron/reconcile-ads/route");
      const run = (token: string, method = "POST") => {
        const request = new Request("http://localhost", {
          method,
          headers: { authorization: token },
        });
        return method === "GET" ? GET(request) : cron(request, provider);
      };
      assert.equal((await run("Bearer bad", "GET")).status, 401);
      for (const token of ["", "Bearer bad"])
        assert.equal((await run(token)).status, 401);
      fail = false;
      assert.equal(
        (await run("Bearer " + process.env.CRON_SECRET)).status,
        200,
      );
      assert.equal(
        (await jobs()).filter((j) => j.status === "succeeded").length,
        2,
      );
      assert.deepEqual(
        await (await run("Bearer " + process.env.CRON_SECRET, "GET")).json(),
        { ok: true, checked: 0 },
      );
    });
    await t.test("TC-09 stale failure cannot undo success", async () => {
      fail = true;
      await advance(id, provider);
      assert.equal(
        (await projectFor(db, uid, p.id)).shots[0].selectedAssetId,
        id,
      );
      assert.equal((await logs()).length, 4);
    });
    await t.test(
      "Export POST only queues, worker checkpoints once, refreshes expired URLs and retries cleanup",
      async () => {
        actor = uid;
        const [copy] = await db
          .insert(adProjects)
          .values({
            ...p,
            id: crypto.randomUUID(),
            shots: shots.map((s) => ({
              ...s,
              selectedAssetId: s.shotId,
              versions: [
                {
                  id: s.shotId,
                  url: "https://cdn.example/clip.mp4",
                  fingerprint: s.fingerprint,
                },
              ],
            })),
          })
          .returning();
        const { POST } = await import("../app/api/ad-studio/[...path]/route");
        const path = ["projects", copy.id, "export"];
        const res = await POST(
          new Request("http://localhost/api/ad-studio/" + path.join("/"), {
            method: "POST",
            headers: { "Idempotency-Key": crypto.randomUUID() },
            body: JSON.stringify({ revision: 0 }),
          }),
          { params: Promise.resolve({ path }) },
        );
        assert.equal(res.status, 200);
        const jobId = (await res.json()).ids[0];
        const read = async () =>
          (await db.select().from(adJobs).where(eq(adJobs.id, jobId)))[0];
        const expire = async () =>
          db
            .update(adJobs)
            .set({ leaseUntil: new Date(0) })
            .where(eq(adJobs.id, jobId));
        let submits = 0,
          checks = 0,
          cleanups = 0;
        const exp: Provider = {
          prepare: async (j) => ({
            mode: "local",
            clips: [...(j.input.preparation?.clips ?? []), "clip"],
            ready: !!j.input.preparation,
          }),
          submit: async (j) => {
            assert.equal(j.input.preparation?.clips.length, 2);
            submits++;
            return crypto.randomUUID();
          },
          status: async () => ({ url: ++checks === 1 ? "expired" : "fresh" }),
          persist: async (_, url) => {
            if (url === "expired") throw Error("410");
            assert.equal(url, "fresh");
            return "https://cdn.example/final.mp4";
          },
          cleanup: async () => {
            if (++cleanups === 1) throw Error("503");
          },
        };
        await reconcile(exp, copy.id);
        await advance(jobId, exp, false);
        assert.equal((await read()).status, "queued");
        await advance(jobId, exp);
        assert.equal((await read()).status, "preparing");
        assert.equal(submits, 0);
        await Promise.all([advance(jobId, exp), advance(jobId, exp)]);
        assert.equal(submits, 1);
        if (!checks) await advance(jobId, exp);
        const retry = await read();
        assert.equal(retry.status, "running");
        assert.equal(retry.result, null);
        await expire();
        await advance(jobId, exp);
        const done = await read();
        assert.equal(done.status, "succeeded");
        assert.ok(done.leaseUntil);
        assert.equal(done.result?.url, "https://cdn.example/final.mp4");
        assert.equal(checks, 2);
        assert.equal(submits, 1);
        await expire();
        await reconcile(exp);
        assert.equal(cleanups, 2);
        assert.equal((await read()).leaseUntil, null);
        const failed = (await enqueue(uid, copy.id, "export", "broken", 0))
          .ids[0];
        await advance(failed, {
          ...exp,
          prepare: async () => {
            throw Error("upload failed");
          },
        });
        assert.equal(cleanups, 3);
        assert.equal(submits, 1);
        assert.equal((await logs()).length, 4);
      },
    );
    await t.test(
      "Worker checkpoints one cloud export per pass without starving shot jobs behind a full batch",
      async (t) => {
        const { prepareSequence, preparedInput } = await import(
          "../lib/ad-studio/providers/fal-compose"
        );
        const { BATCH_SIZE } = await import("../lib/ad-studio/reconcile");
        const owner = crypto.randomUUID();
        await db
          .insert(user)
          .values({ id: owner, email: owner + "@example.test" });
        t.after(async () => {
          await db.delete(user).where(eq(user.id, owner));
        });
        const complete = shots.map((s) => ({
          ...s,
          selectedAssetId: s.shotId,
          versions: [
            {
              id: s.shotId,
              url: "https://cdn.example/clip.mp4",
              fingerprint: s.fingerprint,
            },
          ],
        }));
        const projects = await db
          .insert(adProjects)
          .values(
            Array.from({ length: BATCH_SIZE + 2 }, () => ({
              ...p,
              id: crypto.randomUUID(),
              userId: owner,
              shots: complete,
              endCardSeconds: 2,
              targetDurationSeconds: 22,
            })),
          )
          .returning();
        const draft = projects.pop()!;
        const base = {
          userId: owner,
          input: { sub: 0, oneTime: 0, revision: 0 },
          provider: "fal",
          providerModel: "test",
        };
        const exports = await db
          .insert(adJobs)
          .values(
            projects.map((project, i) => ({
              ...base,
              projectId: project.id,
              kind: "export_compose" as const,
              targetKey: "export",
              idempotencyKey: crypto.randomUUID(),
              updatedAt: new Date(1000 + i),
            })),
          )
          .returning();
        await db.insert(adJobs).values([
          {
            ...base,
            projectId: draft.id,
            kind: "shot_tts",
            targetKey: "tts:" + shot,
            idempotencyKey: crypto.randomUUID(),
          },
          {
            ...base,
            projectId: draft.id,
            kind: "shot_video",
            targetKey: "shot:" + shot,
            idempotencyKey: crypto.randomUUID(),
            provider: "kie",
          },
        ]);
        const uploads: string[] = [],
          submits: string[] = [];
        let preparations = 0;
        const worker: Provider = {
          prepare: async (j, project) => {
            preparations++;
            return prepareSequence(
              project,
              async (name) => {
                uploads.push(name);
                return name;
              },
              j.input.preparation ?? { mode: "cloud", clips: [], ready: false },
              async () => assert.fail("unexpected download"),
              async () => 15360,
            );
          },
          submit: async (j, project) => {
            if (j.kind === "export_compose") {
              const payload = preparedInput(project, j.input.preparation!);
              assert.equal(payload.tracks[1].keyframes[0].url, "score.wav");
            }
            submits.push(j.kind);
            return crypto.randomUUID();
          },
          status: async () => "pending",
          persist: async () => assert.fail("premature persistence"),
        };
        const readFirst = async () =>
          (
            await db.select().from(adJobs).where(eq(adJobs.id, exports[0].id))
          )[0];
        assert.equal(await reconcile(worker), 3);
        assert.equal(preparations, 1);
        assert.deepEqual(uploads, ["card.mp4"]);
        assert.deepEqual(submits.sort(), ["shot_tts", "shot_video"]);
        const saved = await readFirst();
        assert.equal(saved.status, "preparing");
        assert.equal(saved.input.preparation?.clips.at(-1), "card.mp4");
        assert.equal(saved.input.preparation?.ready, false);
        assert.equal(saved.leaseUntil, null);
        assert.equal(saved.providerTaskId, null);
        await reconcile(worker, projects[0].id);
        assert.equal(preparations, 1);
        await reconcile(worker);
        assert.equal(preparations, 2);
        assert.deepEqual(uploads, ["card.mp4", "score.wav"]);
        assert.equal(submits.filter((v) => v === "export_compose").length, 1);
        const sent = await readFirst();
        assert.equal(sent.status, "running");
        assert.equal(sent.input.preparation?.ready, true);
        assert.equal(sent.providerTaskId?.length, 36);
      },
    );
    await t.test(
      "cap across queued tasks and refund unknown submission",
      async () => {
        await db
          .update(usage)
          .set({ oneTimeCreditsBalance: 160 })
          .where(eq(usage.userId, uid));
        const p2 = (
          await db
            .insert(adProjects)
            .values({ ...p, id: crypto.randomUUID() })
            .returning()
        )[0];
        const batch = await enqueue(uid, p2.id, "batch", "multi", 0);
        calls = 0;
        await Promise.all(batch.ids.map((id) => advance(id, provider)));
        assert.equal(calls, 3);
        const queued = (
          await db.select().from(adJobs).where(eq(adJobs.projectId, p2.id))
        ).filter((job) => job.status === "queued");
        assert.equal(queued.length, 2);
        await db
          .update(adJobs)
          .set({ status: "submitting", leaseUntil: new Date(0) })
          .where(eq(adJobs.id, queued[0].id));
        await advance(queued[0].id, provider);
        const [recovered] = await db
          .select()
          .from(adJobs)
          .where(eq(adJobs.id, queued[0].id));
        assert.equal(recovered.refunded, true);
        assert.equal(calls, 3);
      },
    );
    const voice = "en_male_trust";
    const spoken = shots.slice(0, 4).map((s) => ({
      ...s,
      selectedAssetId: s.shotId,
      versions: [
        {
          id: s.shotId,
          fingerprint: s.fingerprint,
          url: "https://example.org/clip.mp4",
        },
      ],
      voiceoverText: "A fresh cup.",
    }));
    const [ad] = await db
      .insert(adProjects)
      .values({
        ...p,
        id: crypto.randomUUID(),
        userId: other,
        shots: spoken,
        targetDurationSeconds: 16,
        timeline: { ...defaults, voice },
      })
      .returning();
    await db.insert(usage).values({
      userId: other,
      subscriptionCreditsBalance: 1,
      oneTimeCreditsBalance: 4,
    });
    const read = () => projectFor(db, other, ad.id);
    const balance = async () => {
      const [u] = await db.select().from(usage).where(eq(usage.userId, other));
      return [u.subscriptionCreditsBalance, u.oneTimeCreditsBalance];
    };
    const history = () =>
      db.select().from(creditLogs).where(eq(creditLogs.userId, other));
    const attempt = (key: string, action = "tts:" + shot, rev = 0) =>
      enqueue(other, ad.id, action, key, rev);
    const tts: Provider = {
      submit: async () => crypto.randomUUID(),
      status: async () => "failed",
      persist: async () => "https://r2.example/voice.mp3",
    };
    let task = "";
    await t.test(
      "TC-TTS-06 concurrent voice charges and active target deduplication",
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 10 }, (_, i) =>
            attempt(i % 2 ? "same" : "other"),
          ),
        );
        task = responses[0].ids[0];
        assert.ok(responses.every((r) => r.ids[0] === task));
        const rows = await db
          .select()
          .from(adJobs)
          .where(eq(adJobs.projectId, ad.id));
        assert.equal(rows.length, 1);
        assert.equal(rows[0].kind, "shot_tts");
        assert.equal(rows[0].creditsCharged, 2);
        assert.deepEqual(await balance(), [0, 3]);
        assert.match(
          (await history())[0].notes!,
          /\[audio\].*minimax.*sub=1,oneTime=1/,
        );
        await reconcile(tts, ad.id);
        const [running] = await db
          .select()
          .from(adJobs)
          .where(eq(adJobs.id, task));
        assert.equal(running.status, "running");
      },
    );
    await t.test(
      "TC-TTS-07 repeated failures refund each bucket once",
      async () => {
        await Promise.all(
          Array.from({ length: 5 }, () => advance(task, tts, false)),
        );
        await advance(task, tts);
        assert.deepEqual(await balance(), [1, 4]);
        assert.deepEqual(
          (await history()).map((r) => r.amount).sort(),
          [-2, 2],
        );
        const [row] = await db.select().from(adJobs).where(eq(adJobs.id, task));
        const key = row.idempotencyKey.split(":")[4];
        assert.deepEqual((await attempt(key)).ids, [task]);
        assert.equal((await history()).length, 2);
      },
    );
    await t.test(
      "TC-TTS-08 partial batch stops at two of four with five credits",
      async () => {
        const batch = await attempt("partial", "tts-batch");
        assert.equal(batch.ids.length, 2);
        assert.deepEqual(
          batch.insufficient,
          spoken.slice(2).map((s) => "tts:" + s.shotId),
        );
        assert.deepEqual(await balance(), [0, 1]);
        await reconcile(tts, ad.id);
        await reconcile(tts, ad.id);
        assert.deepEqual(await balance(), [1, 4]);
      },
    );
    await t.test(
      "TC-TTS-09 missing and active audio block export, completed speech does not use quota",
      async () => {
        await assert.rejects(attempt("no", "export"), {
          status: 409,
          message: /missing voiceovers/,
        });
        for (let n = 0; n < 8; n++) {
          const r = await attempt("retry" + n);
          await advance(r.ids[0], tts);
          await advance(r.ids[0], tts);
        }
        const { modify } = await import("../lib/ad-studio/projects");
        const save = (voice: "off" | "en_male_trust", revision: number) =>
          modify(other, ad.id, "edit", {
            revision,
            shots: spoken,
            price: "",
            cta: "",
            timeline: { ...defaults, voice },
            endCardSeconds: 0,
          });
        const r = await attempt("running");
        await advance(r.ids[0], tts);
        await save("off", 0);
        await assert.rejects(attempt("busy", "export", 1), {
          status: 409,
          message: /busy/,
        });
        await advance(r.ids[0], tts);
        const exportJob = await attempt("yes", "export", 1);
        assert.equal(exportJob.ids.length, 1);
        await advance(exportJob.ids[0], tts);
        await save(voice, 1);
      },
    );
    await t.test(
      "TC-TTS-10 late audio enters history without changing selection or video",
      async () => {
        const { modify } = await import("../lib/ad-studio/projects");
        const success: Provider = {
          ...tts,
          status: async () => ({
            url: "https://provider.example/a",
            durationMs: 1728,
          }),
        };
        const [id] = (await attempt("first", "tts:" + shot, 2)).ids;
        await advance(id, success, false);
        await advance(id, success, false);
        const before = await read();
        assert.equal(before.shots[0].selectedVoiceoverId, id);
        assert.equal(before.shots[0].voiceoverVersions?.[0].durationMs, 1728);
        const redo = (await attempt("redo", "tts:" + shot, before.revision))
          .ids[0];
        await advance(redo, success, false);
        const draft = {
          revision: before.revision,
          shots: before.shots,
          price: "",
          cta: "",
          timeline: before.timeline,
          endCardSeconds: 0,
        };
        await assert.rejects(
          modify(other, ad.id, "edit", {
            ...draft,
            shots: before.shots.slice(1),
          }),
          { status: 409 },
        );
        draft.shots[0].voiceoverText = "Changed";
        await modify(other, ad.id, "edit", draft);
        await advance(redo, success, false);
        await advance(redo, success, false);
        const after = await read();
        assert.equal(after.shots[0].selectedVoiceoverId, id);
        assert.equal(after.shots[0].selectedAssetId, shot);
        assert.equal(after.shots[0].voiceoverVersions?.length, 2);
        assert.equal(after.shots[0].voiceoverText, "Changed");
        assert.equal(after.latestExportUrl, null);
        assert.deepEqual(await balance(), [0, 1]);
      },
    );
    await t.test(
      "V2 keyframe charge, repeated failure, partial batch, conflict and replay",
      async () => {
        const before = await read();
        const rev = before.revision;
        const action = "frame:" + shot;
        const count = (await history()).length;
        await db
          .update(usage)
          .set({ subscriptionCreditsBalance: 9, oneTimeCreditsBalance: 11 })
          .where(eq(usage.userId, other));
        const requests = await Promise.all(
          Array.from({ length: 10 }, () => attempt("same-frame", action, rev)),
        );
        const key = requests[0].ids[0];
        assert.ok(requests.every((r) => r.ids[0] === key));
        assert.deepEqual(await balance(), [0, 5]);
        assert.equal((await history()).length, count + 1);
        const [job] = await db.select().from(adJobs).where(eq(adJobs.id, key));
        assert.deepEqual(
          [job.kind, job.providerModel, job.creditsCharged],
          ["shot_keyframe", "nano-banana-3", 15],
        );
        await assert.rejects(attempt("conflict", shot, rev), { status: 409 });
        await advance(key, tts, false);
        await Promise.all(
          Array.from({ length: 5 }, () => advance(key, tts, false)),
        );
        assert.deepEqual(await balance(), [9, 11]);
        assert.equal((await history()).length, count + 2);
        assert.deepEqual((await attempt("same-frame", action, rev)).ids, [key]);
        const batch = await attempt("frames", "frame-batch", rev);
        assert.equal(batch.ids.length, 1);
        assert.equal(batch.insufficient.length, before.shots.length - 1);
        const success: Provider = {
          ...tts,
          status: async () => ({ url: "https://example.org/frame" }),
          persist: async () => "https://example.org/frame.png",
        };
        await advance(batch.ids[0], success, false);
        await advance(batch.ids[0], success, false);
        const after = await read();
        assert.ok(after.shots[0].stale);
        assert.equal(after.shots[0].selectedKeyframeId, batch.ids[0]);
        assert.equal(after.shots[0].keyframeVersions?.length, 1);
        assert.equal(
          after.shots[0].versions.length,
          before.shots[0].versions.length,
        );
        assert.deepEqual(
          (await attempt("frames", "frame-batch", rev)).ids,
          batch.ids,
        );
        assert.deepEqual(await balance(), [0, 5]);
        const { modify } = await import("../lib/ad-studio/projects");
        const copy = await modify(other, ad.id, "variant", {
          opening: false,
          price: "$5",
          cta: "Shop",
        });
        assert.ok(
          "shots" in copy && copy.shots[0].selectedKeyframeId === batch.ids[0],
        );
        await assert.rejects(
          modify(other, ad.id, "variant", { mode: "price", revision: rev }),
          { status: 409 },
        );
        assert.deepEqual((await read()).product, before.product);
      },
    );
    await t.test(
      "V2 database enforces the six-second boundary and minimum footage",
      async () => {
        await assert.rejects(
          db
            .update(adProjects)
            .set({ targetDurationSeconds: 6, endCardSeconds: 4 })
            .where(eq(adProjects.id, ad.id)),
        );
        await db
          .update(adProjects)
          .set({ targetDurationSeconds: 6, endCardSeconds: 3 })
          .where(eq(adProjects.id, ad.id));
        assert.equal((await read()).targetDurationSeconds, 6);
      },
    );
    await t.test(
      "Welcome trial, paid redo and 720p batch match the displayed prices",
      async () => {
        for (const [resolution, seconds, available, expected] of [
          ["360p", [3, 7], 25, 24],
          ["720p", [3, 5, 5], 195, 195],
        ] as const) {
          const trial = resolution === "360p";
          const [project] = await db
            .insert(adProjects)
            .values({
              ...p,
              id: crypto.randomUUID(),
              userId: other,
              resolution,
              endCardSeconds: 2,
              targetDurationSeconds: trial ? 12 : 15,
              shots: seconds.map((durationSeconds, i) =>
                editShot({ ...shots[i], durationSeconds }),
              ),
            })
            .returning();
          await db
            .update(usage)
            .set({
              subscriptionCreditsBalance: 0,
              oneTimeCreditsBalance: available,
            })
            .where(eq(usage.userId, other));
          const result = await enqueue(other, project.id, "batch", "price", 0);
          assert.equal(result.ids.length, trial ? 1 : 3);
          assert.equal(result.insufficient.length, trial ? 1 : 0);
          assert.deepEqual(await balance(), [0, available - expected]);
          for (const id of result.ids) {
            await advance(id, tts, false);
            await advance(id, tts, false);
          }
          assert.deepEqual(await balance(), [0, available]);
          if (trial) {
            const [redo] = await db
              .insert(adProjects)
              .values({
                ...ad,
                id: crypto.randomUUID(),
                resolution,
                timeline: defaults,
              })
              .returning();
            const insufficient = await enqueue(other, redo.id, shot, "redo", 0);
            assert.equal(insufficient.ids.length, 0);
            assert.deepEqual(await balance(), [0, 25]);
            await db
              .update(usage)
              .set({ oneTimeCreditsBalance: 32 })
              .where(eq(usage.userId, other));
            const paid = await enqueue(other, redo.id, shot, "paid-redo", 0);
            assert.equal(paid.ids.length, 1);
            assert.deepEqual(await balance(), [0, 0]);
          }
        }
      },
    );
  },
);
