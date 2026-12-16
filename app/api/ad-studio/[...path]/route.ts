import { direct } from "@/lib/ad-studio/director";
import { limitStudio } from "@/lib/ad-studio/rate-limit";
import {
  importProduct,
  importImages,
  pageInput,
  imageInput,
} from "@/lib/ad-studio/url-import";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { adJobs as jobs } from "@/lib/db/schema";
import { createPresignedUploadUrl } from "@/lib/cloudflare/r2";
import { getRateLimiter } from "@/lib/upstash";
import {
  MAX_VIDEO_IMAGE_BYTES,
  VIDEO_IMAGE_TYPES,
} from "@/config/video-images";
import { AdError } from "@/lib/ad-studio/model";
import { projectFor, enqueue } from "@/lib/ad-studio/credits";
import { advance, reconcile } from "@/lib/ad-studio/reconcile";
import { provider, verifyCallback } from "@/lib/ad-studio/providers";
import {
  createProject,
  listProjects,
  details,
  plan,
  modify,
} from "@/lib/ad-studio/projects";

const limit = getRateLimiter({
  prefix: "ad-uploads",
  maxRequests: 30,
  window: "1 m",
});
const uuid = z.string().uuid();
const upload = z.object({
  projectId: uuid,
  size: z.number().int().positive().max(MAX_VIDEO_IMAGE_BYTES),
  contentType: z.enum(VIDEO_IMAGE_TYPES),
});
function requireStorage() {
  if (
    !process.env.R2_PUBLIC_URL?.startsWith("https://") ||
    !URL.canParse(process.env.R2_PUBLIC_URL)
  )
    throw new AdError(503, "Storage not configured");
}
const missing = () => new AdError(404, "Not found");
async function handle(req: Request, path: string[]) {
  const [resource, id, op, shot, generate] = path;
  const post = req.method === "POST",
    get = req.method === "GET";
  if (resource === "jobs" && post && path.length === 3 && op === "callback") {
    uuid.parse(id);
    if (!verifyCallback(id, new URL(req.url).searchParams.get("token") ?? ""))
      throw new AdError(401, "Invalid signature");
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    if (job?.providerTaskId && !job.completedAt) await advance(id, provider);
    return { ok: true };
  }
  const uid = (await getSession())?.user.id;
  if (!uid) throw new AdError(401, "Sign in first");
  const body = async () => req.json().catch(() => null);
  if (
    post &&
    path.length === 1 &&
    (resource === "import-url" || resource === "import-images")
  ) {
    await limitStudio(uid, "ad-import");
    if (resource === "import-url")
      return importProduct(pageInput.parse(await body()).url);
    requireStorage();
    return importImages(uid, imageInput.parse(await body()));
  }
  if (resource === "upload-url" && post && path.length === 1) {
    const { projectId, contentType, size } = upload.parse(await body());
    if (limit && !(await limit.limit(uid)).success)
      throw new AdError(429, "Upload limit reached");
    requireStorage();
    const key = `ad-studio/${uid}/${projectId}/${crypto.randomUUID()}.${contentType.split("/")[1]}`;
    return createPresignedUploadUrl({
      key,
      contentType,
      contentLength: size,
      expiresIn: 300,
    });
  }
  if (resource === "jobs" && get && path.length === 2) {
    const owned = and(eq(jobs.id, uuid.parse(id)), eq(jobs.userId, uid));
    const [job] = await db.select().from(jobs).where(owned);
    if (!job) throw missing();
    await advance(id, provider, false);
    const [updated] = await db.select().from(jobs).where(owned);
    return {
      id,
      status: updated.status,
      refunded: updated.refunded,
      url: updated.status === "succeeded" ? updated.result?.url : null,
    };
  }
  if (resource !== "projects") throw missing();
  if (!id && get) return listProjects(uid);
  if (!id && post) return createProject(uid, await body());
  uuid.parse(id);
  if (path.length === 2) {
    if (get) {
      await projectFor(db, uid, id);
      await reconcile(provider, id);
      return details(uid, id);
    }
    if (req.method === "PATCH") return modify(uid, id, "edit", await body());
    if (req.method === "DELETE") return modify(uid, id, "delete", null);
  }
  if (!post) throw missing();
  if (path.length === 3 && op === "direct")
    return direct(uid, id, await body());
  if (path.length === 3 && op === "variant")
    return modify(uid, id, op, await body());
  if (path.length === 3 && op === "plan") return plan(uid, id);
  const action =
    path.length === 5 && op === "shots" && generate === "keyframe"
      ? "frame:" + uuid.parse(shot)
      : path.length === 3 && op === "generate-keyframe-batch"
        ? "frame-batch"
        : path.length === 5 && op === "shots" && generate === "voiceover"
          ? "tts:" + uuid.parse(shot)
          : path.length === 3 && op === "generate-voiceover-batch"
            ? "tts-batch"
            : path.length === 5 && op === "shots" && generate === "generate"
              ? uuid.parse(shot)
              : path.length === 3 && op === "export"
                ? "export"
                : path.length === 3 && op === "generate-batch"
                  ? "batch"
                  : null;
  if (!action) throw missing();
  const key = uuid.parse(req.headers.get("Idempotency-Key"));
  const { revision } = z
    .object({ revision: z.number().int() })
    .parse(await body());
  const result = await enqueue(uid, id, action, key, revision);
  if (!result.ids.length) throw new AdError(402, "Insufficient credits");
  if (action !== "export") await reconcile(provider, id);
  return result;
}
async function route(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  try {
    return Response.json(await handle(req, (await ctx.params).path), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json(
        {
          error: "Invalid parameters",
          fields: error.issues.map((i) => i.path.join(".")),
        },
        { status: 400 },
      );
    if (error instanceof AdError)
      return Response.json({ error: error.message }, { status: error.status });
    console.error(
      "Ad request failed",
      error instanceof Error ? error.name : "Unknown",
    );
    return Response.json(
      { error: "Could not complete request" },
      { status: 500 },
    );
  }
}
export { route as GET, route as POST, route as PATCH, route as DELETE };
