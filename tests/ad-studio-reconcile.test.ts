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
      oneTimeCreditsBalance: 39,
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
      assert.deepEqual(
        (await logs()).map((l) => l.amount),
        [-25],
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
        [11, 39],
      );
      assert.deepEqual(
        (await logs()).map((l) => l.amount).sort((a, b) => a - b),
        [-25, 25],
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
        -50,
      );
      id = result.ids[0];
      await reconcile(provider, p.id);
    });
    await t.test("TC-11 owner checks", async () => {
      for (const call of [
        projectFor(db, other, p.id),
        enqueue(other, p.id, shot, "key", 0),
        enqueue(other, p.id, "export", "key", 0),
      ])
        await assert.rejects(call, { status: 404 });
    });
    await t.test(
      "TC-11 routes deny other owners including job status and mutations",
      async () => {
        require.cache[require.resolve("../lib/auth/server")] = {
          loaded: true,
          exports: { getSession: async () => ({ user: { id: other } }) },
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
    await t.test("TC-12 cron auth and settle", async () => {
      process.env.CRON_SECRET = crypto.randomUUID();
      assert.deepEqual(await health().json(), { ok: true, status: "healthy" });
      const run = (token: string) =>
        cron(
          new Request("http://localhost", {
            method: "POST",
            headers: { authorization: token },
          }),
          provider,
        );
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
      "cap across queued tasks and refund unknown submission",
      async () => {
        await db
          .update(usage)
          .set({ oneTimeCreditsBalance: 125 })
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
  },
);
