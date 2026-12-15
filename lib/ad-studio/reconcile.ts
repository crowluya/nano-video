import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  adJobs as jobs,
  adProjects as projects,
  type AdJob,
  type AdProject,
} from "@/lib/db/schema";
import { active, projectFor, refund } from "./credits";
import { selected } from "./model";

export interface Provider {
  submit: (j: AdJob, p: AdProject) => Promise<string>;
  status: (j: AdJob) => Promise<"pending" | "failed" | { url: string }>;
  persist: (j: AdJob, url: string) => Promise<string>;
}
const due = and(
  isNull(jobs.completedAt),
  or(isNull(jobs.leaseUntil), sql`${jobs.leaseUntil} < now()`),
);
const current = (j: AdJob) =>
  and(
    eq(jobs.id, j.id),
    eq(jobs.attemptCount, j.attemptCount),
    isNull(jobs.completedAt),
  );

// The lease is committed before any network call. Only queued jobs can be
// submitted. An abandoned submission without an ID is refunded, never resent.
async function claim(id: string) {
  return db.transaction(async (tx) => {
    const [j] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, id), due))
      .for("update", { skipLocked: true });
    if (!j) return;
    if (j.status === "queued") {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${"ad:" + j.userId}))`,
      );
      const busy = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          and(
            eq(jobs.userId, j.userId),
            isNull(jobs.completedAt),
            inArray(jobs.status, ["submitting", "running", "persisting"]),
          ),
        )
        .limit(3);
      if (busy.length >= 3) {
        await tx
          .update(jobs)
          .set({ leaseUntil: sql`now()+interval '5 seconds'` })
          .where(eq(jobs.id, j.id));
        return;
      }
    }
    const [claimed] = await tx
      .update(jobs)
      .set({
        status: j.status === "queued" ? "submitting" : j.status,
        startedAt: j.startedAt ?? new Date(),
        attemptCount: j.attemptCount + 1,
        leaseUntil: sql`now()+interval '10 minutes'`,
      })
      .where(eq(jobs.id, j.id))
      .returning();
    return { job: claimed, submit: j.status === "queued" };
  });
}

async function finish(j: AdJob, url?: string) {
  await db.transaction(async (tx) => {
    const p = await projectFor(tx, j.userId, j.projectId, true);
    const [locked] = await tx
      .select()
      .from(jobs)
      .where(current(j))
      .for("update");
    if (!locked) return;
    const failed = !url;
    const refunded = failed && (await refund(tx, locked));
    await tx
      .update(jobs)
      .set({
        completedAt: new Date(),
        status: failed ? "failed" : "succeeded",
        refunded,
        result: url ? { url } : null,
        leaseUntil: null,
        lastError: failed ? "Generation failed" : null,
      })
      .where(current(j));
    const patch: Partial<AdProject> = {};
    if (url && j.kind === "shot_video") {
      const shot = p.shots.find((s) => "shot:" + s.shotId === j.targetKey);
      if (shot && j.input.fingerprint) {
        shot.versions.push({ id: j.id, url, fingerprint: j.input.fingerprint });
        if (
          shot.fingerprint === j.input.fingerprint &&
          (shot.selectedAssetId ?? null) === (j.input.selection ?? null)
        ) {
          shot.selectedAssetId = j.id;
          shot.stale = false;
          patch.latestExportUrl = null;
        }
        patch.shots = p.shots;
        patch.revision = p.revision + 1;
      }
    } else if (url && p.revision === j.input.revision) {
      patch.latestExportUrl = url;
      patch.exportCount = p.exportCount + 1;
    }
    const more = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(active(p.id))
      .limit(1);
    patch.status = more.length
      ? "generating"
      : failed
        ? "failed"
        : j.kind === "export_compose"
          ? "completed"
          : p.shots.every(selected)
            ? "ready"
            : "draft";
    await tx.update(projects).set(patch).where(eq(projects.id, p.id));
  });
}

export async function advance(id: string, provider: Provider) {
  const work = await claim(id);
  if (!work) return;
  const j = work.job;
  if (work.submit) {
    let task: string;
    try {
      const p = await projectFor(db, j.userId, j.projectId);
      task = await provider.submit(j, p);
      if (!task) throw new Error("Missing task ID");
    } catch {
      return finish(j);
    }
    // Never treat a database error after upstream acceptance as a new submission.
    await db
      .update(jobs)
      .set({ providerTaskId: task, status: "running", leaseUntil: null })
      .where(current(j));
    return;
  }
  if (!j.providerTaskId) return finish(j);
  let state: Awaited<ReturnType<Provider["status"]>>;
  try {
    state = j.result ?? (await provider.status(j));
    if (state === "pending") {
      if (j.startedAt && Date.now() - j.startedAt.getTime() > 86400000)
        return finish(j);
      await db
        .update(jobs)
        .set({ leaseUntil: sql`now()+interval '4 seconds'` })
        .where(current(j));
      return;
    }
    if (state !== "failed") {
      await db
        .update(jobs)
        .set({ status: "persisting", result: state })
        .where(current(j));
      const url = await provider.persist(j, state.url);
      return finish(j, url);
    }
  } catch {
    if (j.startedAt && Date.now() - j.startedAt.getTime() > 86400000)
      return finish(j);
    await db
      .update(jobs)
      .set({
        leaseUntil: sql`now()+interval '30 seconds'`,
        lastError: "Retrying status or storage",
      })
      .where(current(j));
    return;
  }
  return finish(j);
}
export const BATCH_SIZE = 20;
export async function reconcile(provider: Provider, projectId?: string) {
  const list = await db.transaction((tx) =>
    tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(due, projectId ? eq(jobs.projectId, projectId) : undefined))
      .orderBy(asc(jobs.updatedAt))
      .limit(BATCH_SIZE)
      .for("update", { skipLocked: true }),
  );
  for (let i = 0; i < list.length; i += 3)
    await Promise.all(list.slice(i, i + 3).map((j) => advance(j.id, provider)));
  return list.length;
}
