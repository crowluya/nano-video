import test from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import {
  defaults,
  editShot,
  voiceFingerprint,
  overlongVoice,
} from "../lib/ad-studio/model";
import { analysis, creativeRequest } from "../lib/ad-studio/creative";
import { normalizePlan } from "../lib/ad-studio/planner";

const input = {
  revision: 0,
  title: "Lamp",
  features: "Warm light",
  direction: "Evening",
  idea: "",
  script: "Turn on the lamp",
  seconds: 37,
  action: "board",
};
const product = {
  images: ["https://example.org/lamp.jpg"],
  brand: "",
  features: "Warm light",
  price: "",
  cta: "",
};
const brief = {
  title: "Lamp",
  language: "English",
  aspectRatio: "9:16" as const,
  resolution: "720p" as const,
  product,
  endCardSeconds: 2,
};
test("Guided boards honor a custom runtime including the card", () => {
  for (const targetDurationSeconds of [6, 37, 45, 60, 120]) {
    const count = Math.ceil((targetDurationSeconds - 2) / 8);
    const { shots } = normalizePlan(
      { ...brief, targetDurationSeconds },
      {
        appearance: "Lamp",
        shots: Array.from({ length: count }, (_, i) => ({
          durationSeconds: 8,
          prompt: "Scene " + i,
          subtitleText: "Light",
        })),
      },
    );
    assert.equal(shots.length, count);
    assert.equal(
      shots.reduce((n, s) => n + s.durationSeconds, 2),
      targetDurationSeconds,
    );
    assert.ok(
      shots.every(
        (s, i) =>
          s.prompt === "Scene " + i &&
          s.durationSeconds >= 3 &&
          s.durationSeconds <= 15,
      ),
    );
  }
  assert.equal(
    creativeRequest.safeParse({ ...input, seconds: 121 }).success,
    false,
  );
  assert.equal(analysis.safeParse({ concepts: [] }).success, false);
});
function spoken() {
  const s = editShot({
    shotId: crypto.randomUUID(),
    durationSeconds: 6,
    prompt: "Room",
    subtitleText: "",
    voiceoverText: "The lamp",
  });
  const id = crypto.randomUUID();
  s.selectedAssetId = id;
  s.versions = [
    { id, fingerprint: s.fingerprint, url: "https://example.org/take.mp4" },
  ];
  s.selectedVoiceoverId = id;
  s.voiceoverVersions = [
    {
      id,
      fingerprint: voiceFingerprint(s, "en_female_warm")!,
      url: "https://example.org/line.mp3",
      durationMs: 7680,
    },
  ];
  return s;
}
test("Only the current narration blocks a cut, exact length is safe", () => {
  const s = spoken();
  assert.equal(overlongVoice(s, "off"), false);
  assert.equal(overlongVoice(s, "en_female_warm"), true);
  assert.equal(
    overlongVoice({ ...s, voiceoverText: "New line" }, "en_female_warm"),
    false,
  );
  s.voiceoverVersions![0].durationMs = 6000;
  assert.equal(overlongVoice(s, "en_female_warm"), false);
});
test(
  "Guided drafts, replan isolation and export in scratch PostgreSQL",
  { skip: !process.env.VIDEO_TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.VIDEO_TEST_DATABASE_URL!);
    assert.ok(
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
        /^\/(test_|omni_)/.test(url.pathname),
    );
    process.env.DATABASE_URL = url.href;
    const { db } = await import("../lib/db");
    const { adProjects, user, adJobs } = await import("../lib/db/schema");
    const { direct } = await import("../lib/ad-studio/director");
    const { createProject } = await import("../lib/ad-studio/projects");
    const { enqueue, projectFor } = await import("../lib/ad-studio/credits");
    const uid = crypto.randomUUID();
    await db.insert(user).values({ id: uid, email: uid + "@example.test" });
    t.after(async () => {
      await db.delete(user).where(eq(user.id, uid));
      await db.$client.end();
    });
    const id = crypto.randomUUID();
    process.env.R2_PUBLIC_URL = "https://media.example.org";
    const urlFor = (id: string) =>
      process.env.R2_PUBLIC_URL +
      "/ad-studio/" +
      uid +
      "/" +
      id +
      "/" +
      crypto.randomUUID() +
      ".jpeg";
    const initial = {
      ...brief,
      id,
      product: { ...product, images: [urlFor(id)] },
      targetDurationSeconds: 37,
    };
    await assert.rejects(
      createProject(uid, {
        ...initial,
        creative: { frames: [{ at: 0, image: urlFor(crypto.randomUUID()) }] },
      }),
      { status: 400 },
    );
    await createProject(uid, {
      ...initial,
      creative: { frames: [{ at: 0, image: urlFor(id) }] },
    });
    const generate = async () => ({
      creative: { frames: [], idea: "", script: "Evening" },
      shots: [],
    });
    await assert.rejects(direct(crypto.randomUUID(), id, input, generate), {
      status: 404,
    });
    const both = await Promise.allSettled(
      [1, 2].map(() =>
        direct(uid, id, { ...input, action: "write" }, generate),
      ),
    );
    assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(both.find((x) => x.status === "rejected")?.reason.status, 409);
    const p = await projectFor(db, uid, id);
    assert.equal(p.revision, 1);
    assert.equal(p.product.creative?.script, "Evening");
    await assert.rejects(
      direct(uid, id, { ...input, revision: 1 }, async () => {
        throw new Error("provider error");
      }),
      { status: 502 },
    );
    assert.deepEqual(await projectFor(db, uid, id), p);
    const [paid] = await db
      .insert(adProjects)
      .values({
        ...brief,
        userId: uid,
        shots: [spoken()],
        timeline: { ...defaults, voice: "en_female_warm" },
        targetDurationSeconds: 8,
        latestExportUrl: "https://example.org/ad.mp4",
      })
      .returning();
    await assert.rejects(
      enqueue(uid, paid.id, "export", crypto.randomUUID(), 0),
      { status: 409, message: /extend shot 1/ },
    );
    assert.equal(
      (await db.select().from(adJobs).where(eq(adJobs.projectId, paid.id)))
        .length,
      0,
    );
    const copy = await direct(
      uid,
      paid.id,
      { ...input, action: "write" },
      generate,
    );
    assert.equal(copy.parentProjectId, paid.id);
    assert.equal(copy.latestExportUrl, null);
    assert.equal(copy.targetDurationSeconds, 37);
    assert.deepEqual(await projectFor(db, uid, paid.id), paid);
  },
);
