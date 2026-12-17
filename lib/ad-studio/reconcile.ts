import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  not,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/lib/db";
import {
  adJobs as jobs,
  adProjects as projects,
  type AdJob,
  type AdProject,
} from "@/lib/db/schema";
import { active, projectFor, refund } from "./credits";
import {
  editShot,
  framePrompt,
  selected,
  voiceFingerprint,
  needsVoiceover,
} from "./model";

type Result = NonNullable<AdJob["result"]>;
export interface Provider {
  prepare?: (
    j: AdJob,
    p: AdProject,
  ) => Promise<NonNullable<AdJob["input"]["preparation"]>>;
  cleanup?: (id: string) => Promise<void>;
  submit: (j: AdJob, p: AdProject) => Promise<string>;
  status: (j: AdJob) => Promise<"pending" | "failed" | Result>;
  persist: (
    j: AdJob,
    url: string,
    durationMs?: number,
  ) => Promise<string | Result>;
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
// Only the scheduled worker may start export work. Polling and callbacks
// can still settle submitted jobs without running encoders.
const pollable = or(
  inArray(jobs.kind, ["shot_video", "shot_tts", "shot_keyframe"]),
  isNotNull(jobs.providerTaskId),
);
async function claim(id: string, worker: boolean) {
  return db.transaction(async (tx) => {
    const [j] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, id), due, worker ? undefined : pollable))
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
            inArray(jobs.status, [
              "preparing",
              "submitting",
              "running",
              "persisting",
            ]),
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
    const prepare =
      j.kind === "export_compose" &&
      (j.status === "queued" || j.status === "preparing");
    const [claimed] = await tx
      .update(jobs)
      .set({
        status: prepare
          ? "preparing"
          : j.status === "queued"
            ? "submitting"
            : j.status,
        startedAt: j.startedAt ?? new Date(),
        attemptCount: j.attemptCount + 1,
        leaseUntil: prepare
          ? sql`now()+interval '2 minutes'`
          : sql`now()+interval '10 minutes'`,
      })
      .where(eq(jobs.id, j.id))
      .returning();
    return { job: claimed, submit: prepare || j.status === "queued" };
  });
}

// A terminal export with a non-null lease has a durable cleanup obligation.
// Never roll back settlement because an object store deletion failed.
async function clean(id: string, provider: Provider) {
  if (!provider.cleanup) return;
  try {
    await provider.cleanup(id);
  } catch {
    await db
      .update(jobs)
      .set({ leaseUntil: sql`now()+interval '2 minutes'` })
      .where(
        and(
          eq(jobs.id, id),
          isNotNull(jobs.completedAt),
          isNotNull(jobs.leaseUntil),
        ),
      );
    return;
  }
  await db
    .update(jobs)
    .set({ leaseUntil: null })
    .where(and(eq(jobs.id, id), isNotNull(jobs.completedAt)));
}
async function finish(j: AdJob, provider: Provider, result?: Result) {
  const url = result?.url;
  const cleanup = await db.transaction(async (tx) => {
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
        result: result ?? null,
        leaseUntil: j.kind === "export_compose" ? new Date() : null,
        lastError: failed ? "Generation failed" : null,
      })
      .where(current(j));
    const patch: Partial<AdProject> = {};
    if (url && j.kind === "shot_keyframe") {
      const shot = p.shots.find((s) => "frame:" + s.shotId === j.targetKey);
      const fingerprint = j.input.fingerprint;
      if (!shot || !fingerprint) throw new Error("Invalid keyframe settlement");
      (shot.keyframeVersions ??= []).push({ id: j.id, url, fingerprint });
      if (
        framePrompt(shot) === fingerprint &&
        (shot.selectedKeyframeId ?? null) === (j.input.selection ?? null)
      ) {
        Object.assign(
          shot,
          editShot({ ...shot, selectedKeyframeId: j.id }, shot),
        );
        patch.latestExportUrl = null;
      }
      patch.shots = p.shots;
      patch.revision = p.revision + 1;
    } else if (url && j.kind === "shot_video") {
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
    } else if (url && j.kind === "shot_tts") {
      const shot = p.shots.find((s) => "tts:" + s.shotId === j.targetKey);
      const fingerprint = j.input.fingerprint;
      if (!shot || !fingerprint || !result.durationMs)
        throw new Error("Invalid voiceover settlement");
      (shot.voiceoverVersions ??= []).push({
        id: j.id,
        url,
        fingerprint,
        durationMs: result.durationMs,
      });
      if (
        voiceFingerprint(shot, p.timeline.voice) === fingerprint &&
        (shot.selectedVoiceoverId ?? null) === (j.input.selection ?? null)
      ) {
        shot.selectedVoiceoverId = j.id;
        patch.latestExportUrl = null;
      }
      patch.shots = p.shots;
      patch.revision = p.revision + 1;
    } else if (
      url &&
      j.kind === "export_compose" &&
      p.revision === j.input.revision
    ) {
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
          : p.shots.every(
                (s) => selected(s) && !needsVoiceover(s, p.timeline.voice),
              )
            ? "ready"
            : "draft";
    await tx.update(projects).set(patch).where(eq(projects.id, p.id));
    return j.kind === "export_compose";
  });
  if (cleanup) await clean(j.id, provider);
}

export async function advance(id: string, provider: Provider, worker = true) {
  const work = await claim(id, worker);
  if (!work) return;
  let j = work.job;
  if (work.submit) {
    let task: string;
    try {
      const p = await projectFor(db, j.userId, j.projectId);
      if (j.status === "preparing") {
        if (!provider.prepare) throw new Error("Missing export preparation");
        const preparation = await provider.prepare(j, p);
        const [saved] = await db
          .update(jobs)
          .set({
            input: { ...j.input, preparation },
            status: preparation.ready ? "submitting" : "preparing",
            leaseUntil: preparation.ready
              ? sql`now()+interval '10 minutes'`
              : null,
          })
          .where(current(j))
          .returning();
        // Persist the claim before the only irreversible provider call.
        if (!saved || !preparation.ready) return;
        j = saved;
      }
      task = await provider.submit(j, p);
      if (!task) throw new Error("Missing task ID");
    } catch {
      return finish(j, provider);
    }
    // Never treat a database error after upstream acceptance as a new submission.
    await db
      .update(jobs)
      .set({ providerTaskId: task, status: "running", leaseUntil: null })
      .where(current(j));
    return;
  }
  if (!j.providerTaskId) return finish(j, provider);
  let state: Awaited<ReturnType<Provider["status"]>>;
  try {
    state = await provider.status(j);
    if (state === "pending") {
      if (j.startedAt && Date.now() - j.startedAt.getTime() > 86400000)
        return finish(j, provider);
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
      const stored = await provider.persist(j, state.url, state.durationMs);
      const result =
        typeof stored === "string" ? { ...state, url: stored } : stored;
      if (j.kind === "shot_tts" && !result.durationMs)
        throw new Error("Missing voiceover duration");
      return finish(j, provider, result);
    }
  } catch {
    if (j.startedAt && Date.now() - j.startedAt.getTime() > 86400000)
      return finish(j, provider);
    await db
      .update(jobs)
      .set({
        leaseUntil: sql`now()+interval '30 seconds'`,
        // Temporary result URLs may expire. Refresh the authoritative
        // provider status on every retry without resubmitting the job.
        result: null,
        status: "running",
        lastError: "Retrying status or storage",
      })
      .where(current(j));
    return;
  }
  return finish(j, provider);
}
export const BATCH_SIZE = 20;
export async function reconcile(provider: Provider, projectId?: string) {
  const worker = !projectId;
  const started = Date.now();
  const cleanupDue = and(
    eq(jobs.kind, "export_compose"),
    isNotNull(jobs.completedAt),
    sql`${jobs.leaseUntil} <= now()`,
  );
  const list = await db.transaction(async (tx) => {
    const take = (
      where: ReturnType<typeof and>,
      count: number,
      resumeFirst = false,
    ) =>
      tx
        .select({ id: jobs.id, completed: jobs.completedAt })
        .from(jobs)
        .where(where)
        .orderBy(
          ...(resumeFirst ? [desc(eq(jobs.status, "preparing"))] : []),
          asc(jobs.updatedAt),
          asc(jobs.id),
        )
        .limit(count)
        .for("update", { skipLocked: true });
    if (projectId)
      return take(
        and(due, eq(jobs.projectId, projectId), pollable),
        BATCH_SIZE,
      );

    // Reserve just one preparation slot per worker pass. Filter before LIMIT
    // so a backlog of encodes cannot hide shot jobs or completed exports.
    const preparing = and(
      eq(jobs.kind, "export_compose"),
      inArray(jobs.status, ["queued", "preparing"]),
    )!;
    const heavy = await take(and(due, preparing), 1, true);
    const light = await take(
      or(and(due, not(preparing)), cleanupDue),
      BATCH_SIZE - heavy.length,
    );
    return [...heavy, ...light];
  });
  let checked = 0;
  // Each lane pulls its next job independently while the card or score
  // upload is in flight. Claim still enforces the per-account limit.
  async function runLane() {
    while (checked < list.length) {
      if (worker && Date.now() - started >= 20000) break;
      const j = list[checked++];
      if (j.completed) await clean(j.id, provider);
      else await advance(j.id, provider, worker);
    }
  }
  const lanes = await Promise.allSettled(
    Array.from({ length: Math.min(3, list.length) }, runLane),
  );
  const error = lanes.find((l) => l.status === "rejected");
  if (error) throw error.reason;
  return checked;
}
