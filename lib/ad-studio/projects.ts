import { and, eq, isNull, desc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  adProjects as projects,
  adJobs as jobs,
  type AdProject,
} from "@/lib/db/schema";
import { projectFor, idle, active } from "./credits";
import {
  brief,
  briefFields,
  changes,
  defaultVoice,
  narrationVoice,
  defaults,
  editShot,
  selected,
  needsVoiceover,
  AdError,
} from "./model";
import { planVariant, variantOptions, type VariantMode } from "./variants";
import { limitStudio } from "./rate-limit";
import { target } from "./duration";
import { validImage } from "@/lib/kie/omni";
import { exportMode } from "./providers/fal-compose";
import { planCommercial } from "./planner";
import { source } from "./creative";
import { z } from "zod";

export async function createProject(userId: string, body: unknown) {
  const input = brief.parse(body);
  const { id, creative } = z
    .object({ id: z.string().uuid(), creative: source.optional() })
    .parse(body);
  const root =
    process.env.R2_PUBLIC_URL?.replace(/\/$/, "") +
    "/ad-studio/" +
    userId +
    "/" +
    id +
    "/";
  if (
    ![
      ...input.product.images,
      ...(creative?.frames.map((f) => f.image) ?? []),
    ].every((url) => url.startsWith(root) && validImage(url, userId))
  )
    throw new AdError(400, "Use uploaded product images");
  const [p] = await db
    .insert(projects)
    .values({
      ...input,
      product: { ...input.product, creative },
      id,
      userId,
      timeline: {
        ...defaults,
        voice:
          input.product.templateId === "voice_pitch"
            ? narrationVoice(input.language)
            : creative || input.product.templateId
              ? "off"
              : defaultVoice(input.language),
      },
    })
    .onConflictDoNothing()
    .returning();
  if (!p) throw new AdError(409, "Duplicate project");
  return p;
}
export function listProjects(userId: string) {
  return db
    .select({
      id: projects.id,
      title: projects.title,
      status: projects.status,
      language: projects.language,
      targetDurationSeconds: projects.targetDurationSeconds,
      variantMode: sql<VariantMode | null>`${projects.product}->>'variantMode'`,
    })
    .from(projects)
    .where(and(eq(projects.userId, userId), isNull(projects.deletedAt)))
    .orderBy(desc(projects.updatedAt))
    .limit(50);
}
export async function details(userId: string, id: string) {
  const p = await projectFor(db, userId, id);
  if (
    p.status === "planning" &&
    p.plannedAt &&
    p.plannedAt.getTime() < Date.now() - 90000
  )
    p.status = "failed";
  const pending = await db
    .select({ id: jobs.id, status: jobs.status, targetKey: jobs.targetKey })
    .from(jobs)
    .where(active(id));
  const failures = await db
    .select({ target: jobs.targetKey, refunded: jobs.refunded })
    .from(jobs)
    .where(and(eq(jobs.projectId, id), eq(jobs.status, "failed")))
    .orderBy(desc(jobs.completedAt))
    .limit(3);
  // A completed export may have been encoded by a different worker.
  const [last] = p.latestExportUrl
    ? await db
        .select({ input: jobs.input })
        .from(jobs)
        .where(
          and(
            eq(jobs.projectId, id),
            eq(jobs.kind, "export_compose"),
            eq(jobs.status, "succeeded"),
            sql`${jobs.result}->>'url'=${p.latestExportUrl}`,
          ),
        )
        .orderBy(desc(jobs.completedAt))
        .limit(1)
    : [];
  const mode = last?.input.preparation?.mode ?? (await exportMode());
  return {
    ...p,
    pending,
    failures,
    exportCapabilities: { burnedCaptions: mode === "local" },
  };
}
export async function plan(userId: string, id: string) {
  const p = await db.transaction(async (tx) => {
    const p = await projectFor(tx, userId, id, true);
    if (p.shots.length) throw new AdError(409, "Already planned");
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${"plan:" + userId}))`,
    );
    const [recent] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.userId, userId),
          sql`${projects.plannedAt}>now()-interval '30 seconds'`,
        ),
      )
      .limit(1);
    if (recent) throw new AdError(429, "Wait 30 seconds between plans");
    if (
      p.status === "planning" &&
      p.plannedAt &&
      p.plannedAt.getTime() > Date.now() - 90000
    )
      throw new AdError(409, "Planning in progress");
    const [updated] = await tx
      .update(projects)
      .set({
        status: "planning",
        plannedAt: new Date(),
        revision: p.revision + 1,
      })
      .where(eq(projects.id, id))
      .returning();
    return updated;
  });
  const same = and(
    eq(projects.id, id),
    eq(projects.revision, p.revision),
    isNull(projects.deletedAt),
  );
  try {
    const { shots, appearance } = await planCommercial(p);
    const [updated] = await db
      .update(projects)
      .set({
        shots,
        product: { ...p.product, appearance },
        status: "draft",
        revision: p.revision + 1,
      })
      .where(same)
      .returning();
    if (!updated) throw new AdError(409, "Project changed");
    return updated;
  } catch (error) {
    await db.update(projects).set({ status: "failed" }).where(same);
    if (error instanceof AdError) throw error;
    throw new AdError(502, "Planning failed. Check the images and retry.");
  }
}
export async function modify(
  userId: string,
  id: string,
  action: "edit" | "delete" | "variant",
  body: unknown,
) {
  const result = await db.transaction(async (tx) => {
    const p = await projectFor(tx, userId, id, true);
    // Allow script corrections in flight, but never detach a paid job from its shot.
    const running =
      action === "edit"
        ? await tx
            .select({ kind: jobs.kind, target: jobs.targetKey })
            .from(jobs)
            .where(active(id))
        : [];
    if (action !== "edit") await idle(tx, id);
    if (running.some((j) => j.kind !== "shot_tts"))
      throw new AdError(409, "Wait for current jobs to finish");
    if (action === "delete") {
      await tx
        .update(projects)
        .set({ deletedAt: new Date() })
        .where(eq(projects.id, id));
      return { deleted: true };
    }
    if (!p.shots.length) throw new AdError(409, "Plan first");
    // Rebuild the draft from the locked original. A variant applies edits
    // to the inserted row only, including unsaved shot and timeline edits.
    const isCopy = action === "variant";
    const copy = isCopy
      ? variantOptions
          .extend({
            price: briefFields.shape.product.shape.price.default(
              p.product.price,
            ),
            cta: briefFields.shape.product.shape.cta.default(p.product.cta),
            revision: z.number().int().optional(),
            shots: z.array(z.unknown()).optional(),
          })
          .parse(body)
      : null;
    const data = changes.parse(
      copy && !copy.shots
        ? {
            ...copy,
            shots: p.shots,
            timeline: p.timeline,
            endCardSeconds: p.endCardSeconds,
            revision: copy.revision ?? p.revision,
          }
        : body,
    );

    if (data.revision !== p.revision)
      throw new AdError(409, "Storyboard changed. Refresh and retry.");
    if (new Set(data.shots.map((s) => s.shotId)).size !== data.shots.length)
      throw new AdError(400, "Duplicate shot");
    const shots = data.shots.map((s) =>
      editShot(
        s,
        p.shots.find((old) => old.shotId === s.shotId),
      ),
    );
    if (running.some((j) => !shots.some((s) => "tts:" + s.shotId === j.target)))
      throw new AdError(409, "Wait for voiceover before removing this shot");
    const targetDurationSeconds = target.parse(
      shots.reduce((sum, s) => sum + s.durationSeconds, data.endCardSeconds),
    );
    const draft = {
      shots,
      targetDurationSeconds,
      endCardSeconds: data.endCardSeconds,
      timeline: data.timeline,
      product: { ...p.product, price: data.price, cta: data.cta },
    };
    if (copy) {
      if (copy.mode && copy.mode !== "price")
        return { source: { ...p, ...draft }, options: copy };

      const [created] = await tx
        .insert(projects)
        .values(variant({ ...p, ...draft }, !copy.mode && !!copy.opening))
        .returning();
      return created;
    }
    const [updated] = await tx
      .update(projects)
      .set({
        ...draft,
        latestExportUrl: null,
        status: running.length
          ? "generating"
          : shots.every(
                (s) => selected(s) && !needsVoiceover(s, data.timeline.voice),
              )
            ? "ready"
            : "draft",
        revision: p.revision + 1,
      })
      .where(eq(projects.id, id))
      .returning();
    return updated;
  });
  if (!("source" in result) || !result.source) return result;
  await limitStudio(userId, "ad-variant");
  const changed = await planVariant(result.source, result.options);
  return db.transaction(async (tx) => {
    const current = await projectFor(tx, userId, id, true);
    if (current.revision !== changed.revision)
      throw new AdError(409, "Storyboard changed. Refresh and retry.");
    await idle(tx, id);
    const [created] = await tx
      .insert(projects)
      .values(variant(changed, false, result.options.mode))
      .returning();
    return created;
  });
}
export function variant(
  p: AdProject,
  opening: boolean,
  mode: VariantMode = opening ? "hook" : "price",
) {
  const shots = structuredClone(p.shots);
  if (opening) {
    const first = shots[0];
    shots[0] = editShot({
      shotId: crypto.randomUUID(),
      durationSeconds: first.durationSeconds,
      subtitleText: first.subtitleText,
      voiceoverText: first.voiceoverText,
      prompt:
        "Open on a macro detail, then pull back to reveal the product. " +
        first.prompt.slice(0, 1850),
    });
  }
  return {
    ...brief.parse(p),
    product: { ...p.product, creative: undefined, variantMode: mode },
    parentProjectId: p.id,
    userId: p.userId,
    shots,
    timeline: p.timeline,
    status: shots.every(
      (s) => selected(s) && !needsVoiceover(s, p.timeline.voice),
    )
      ? "ready"
      : "draft",
  };
}
