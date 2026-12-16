import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  adProjects as projects,
  adJobs as jobs,
  creditLogs,
  usage,
  type AdJob,
} from "@/lib/db/schema";
import { IMAGE_MODEL_ID } from "@/config/image";
import { GEMINI_OMNI_MODEL_ID } from "@/config/models";
import {
  AdError,
  timeline,
  selected,
  KEYFRAME_CREDITS,
  framePrompt,
  selectedKeyframe,
  TTS_SHOT_CREDITS,
  voiceFingerprint,
  overlongVoice,
  needsVoiceover,
} from "./model";
import { estimateAdCredits } from "./duration";

export const TTS_MODEL = "fal-ai/minimax/speech-02-turbo";
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function projectFor(
  tx: Tx | typeof db,
  userId: string,
  id: string,
  lock = false,
) {
  const query = tx
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.userId, userId),
        eq(projects.id, id),
        isNull(projects.deletedAt),
      ),
    );
  const [p] = await (lock ? query.for("update") : query);
  if (!p) throw new AdError(404, "Project not found");
  p.timeline = timeline.parse(p.timeline);
  return p;
}
export const active = (project: string) =>
  and(eq(jobs.projectId, project), isNull(jobs.completedAt));
export async function idle(tx: Tx, id: string) {
  if (
    (await tx.select({ id: jobs.id }).from(jobs).where(active(id)).limit(1))
      .length
  )
    throw new AdError(409, "Wait for current jobs to finish");
}

async function ledger(
  tx: Tx,
  userId: string,
  jobId: string,
  sub: number,
  oneTime: number,
  refund: boolean,
  model: string,
) {
  const sign = refund ? 1 : -1;
  const [balance] = await tx
    .update(usage)
    .set({
      subscriptionCreditsBalance: sql`${usage.subscriptionCreditsBalance} + ${sub * sign}`,
      oneTimeCreditsBalance: sql`${usage.oneTimeCreditsBalance} + ${oneTime * sign}`,
    })
    .where(eq(usage.userId, userId))
    .returning();
  const [log] = await tx
    .insert(creditLogs)
    .values({
      userId,
      amount: sign * (sub + oneTime),
      subscriptionBalanceAfter: balance.subscriptionCreditsBalance,
      oneTimeBalanceAfter: balance.oneTimeCreditsBalance,
      type: refund ? "refund_failed_generation" : "feature_usage",
      notes: `[${model === TTS_MODEL ? "audio" : model === IMAGE_MODEL_ID ? "image" : "video"}] [ad:${jobId}] [model:${model}] [bucket:sub=${sub},oneTime=${oneTime}]`,
    })
    .returning({ id: creditLogs.id });
  return log.id;
}
// Called under the terminal job lock, in the same transaction as completedAt.
export async function refund(tx: Tx, job: AdJob) {
  if (job.refunded || job.completedAt || !job.creditsCharged) return false;
  const { sub, oneTime } = job.input;
  if (sub + oneTime !== job.creditsCharged)
    throw new Error("Invalid ad debit split");
  await ledger(tx, job.userId, job.id, sub, oneTime, true, job.providerModel);
  return true;
}

export async function enqueue(
  userId: string,
  projectId: string,
  action: string,
  key: string,
  revision: number,
) {
  return db.transaction(async (tx) => {
    const p = await projectFor(tx, userId, projectId, true);
    const exporting = action === "export";
    const tts = action === "tts-batch" || action.startsWith("tts:");
    const frame = action === "frame-batch" || action.startsWith("frame:");
    const batch =
      action === "frame-batch" || action === "batch" || action === "tts-batch";
    const model = exporting
      ? "fal-ai/ffmpeg-api/compose"
      : tts
        ? TTS_MODEL
        : frame
          ? IMAGE_MODEL_ID
          : GEMINI_OMNI_MODEL_ID;
    const prefix = [userId, projectId, action, key].join(":") + ":";
    const replay = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(sql`starts_with(${jobs.idempotencyKey}, ${prefix})`);
    if (replay.length)
      return { ids: replay.map((j) => j.id), insufficient: [] };
    if (p.revision !== revision || !p.shots.length)
      throw new AdError(409, "Refresh the storyboard");
    const pending = await tx.select().from(jobs).where(active(projectId));
    if (exporting || pending.some((j) => j.kind === "export_compose")) {
      if (pending.length) throw new AdError(409, "Project is busy");
      if (!p.shots.every(selected))
        throw new AdError(409, "Generate every shot first");
      const over = p.shots.findIndex((s) => overlongVoice(s, p.timeline.voice));
      if (over >= 0)
        throw new AdError(
          409,
          "Shorten voiceover or extend shot " + (over + 1),
        );
      if (
        p.shots.reduce((n, s) => n + s.durationSeconds, p.endCardSeconds) !==
        p.targetDurationSeconds
      )
        throw new AdError(409, "Check storyboard duration");
      if (p.shots.some((s) => needsVoiceover(s, p.timeline.voice)))
        throw new AdError(409, "Generate missing voiceovers or turn voice off");
    }
    const targets = exporting
      ? [null]
      : p.shots.filter((s) => {
          if (frame)
            return batch
              ? !selectedKeyframe(s)
              : "frame:" + s.shotId === action;
          if (tts)
            return batch
              ? needsVoiceover(s, p.timeline.voice)
              : "tts:" + s.shotId === action &&
                  !!voiceFingerprint(s, p.timeline.voice);
          return batch ? !selected(s) : s.shotId === action;
        });
    if (!targets.length) throw new AdError(409, "No matching shots");
    const [balance] = await tx
      .select()
      .from(usage)
      .where(eq(usage.userId, userId))
      .for("update");
    let subLeft = balance?.subscriptionCreditsBalance ?? 0,
      otherLeft = balance?.oneTimeCreditsBalance ?? 0;
    const ids: string[] = [],
      insufficient: string[] = [];
    if (exporting) {
      const [limit] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(jobs)
        .where(
          and(
            eq(jobs.userId, userId),
            eq(jobs.kind, "export_compose"),
            sql`${jobs.createdAt} > now() - interval '1 hour'`,
          ),
        );
      if (limit.count >= 10) throw new AdError(429, "Export limit reached");
    }
    for (const shot of targets) {
      if (
        shot &&
        !tts &&
        pending.some(
          (j) => j.targetKey === (frame ? "shot:" : "frame:") + shot.shotId,
        )
      )
        throw new AdError(409, "Wait for the video or keyframe for this shot");
      const targetKey = shot
        ? (tts ? "tts:" : frame ? "frame:" : "shot:") + shot.shotId
        : "export";
      const existing = pending.find((j) => j.targetKey === targetKey);
      if (existing) {
        if (
          tts &&
          shot &&
          existing.input.fingerprint !==
            voiceFingerprint(shot, p.timeline.voice)
        )
          throw new AdError(409, "Wait for the previous voiceover to finish");
        ids.push(existing.id);
        continue;
      }
      const cost = frame
        ? KEYFRAME_CREDITS
        : tts
          ? TTS_SHOT_CREDITS
          : shot
            ? estimateAdCredits([shot.durationSeconds], p.resolution)
            : 0;
      if (insufficient.length || subLeft + otherLeft < cost) {
        insufficient.push(targetKey);
        continue;
      }
      const sub = Math.min(cost, subLeft),
        oneTime = cost - sub;
      subLeft -= sub;
      otherLeft -= oneTime;
      const id = crypto.randomUUID();
      const creditLogId = cost
        ? await ledger(tx, userId, id, sub, oneTime, false, model)
        : null;
      await tx.insert(jobs).values({
        id,
        userId,
        projectId,
        targetKey,
        idempotencyKey: prefix + targetKey,
        kind: exporting
          ? "export_compose"
          : tts
            ? "shot_tts"
            : frame
              ? "shot_keyframe"
              : "shot_video",
        provider: tts || exporting ? "fal" : "kie",
        providerModel: model,
        creditsCharged: cost,
        creditLogId,
        input: {
          sub,
          oneTime,
          revision,
          fingerprint:
            tts && shot
              ? voiceFingerprint(shot, p.timeline.voice)
              : frame && shot
                ? framePrompt(shot)
                : shot?.fingerprint,
          selection: tts
            ? shot?.selectedVoiceoverId
            : frame
              ? shot?.selectedKeyframeId
              : shot?.selectedAssetId,
        },
      });
      ids.push(id);
    }
    if (ids.length)
      await tx
        .update(projects)
        .set({ status: exporting ? "exporting" : "generating" })
        .where(eq(projects.id, projectId));
    return { ids, insufficient };
  });
}
