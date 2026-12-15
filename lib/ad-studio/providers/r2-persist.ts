import { createR2Client } from "@/lib/cloudflare/r2-client";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import type { AdJob } from "@/lib/db/schema";

export function mediaKey(j: AdJob, file: string) {
  return `ad-studio/${j.userId}/${j.projectId}/${j.id}-${file}`;
}
export async function mediaResponse(url: string) {
  if (new URL(url).protocol !== "https:")
    throw new Error("Invalid media source");
  const res = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(120000),
  });
  const size = Number(res.headers.get("content-length"));
  if (
    !res.ok ||
    !res.body ||
    size < 1 ||
    !Number.isSafeInteger(size) ||
    size > 512 * 1024 * 1024
  )
    throw new Error("Invalid media response");
  return { body: res.body, size };
}
export async function persist(j: AdJob, url: string) {
  const { body, size } = await mediaResponse(url);
  const key = mediaKey(j, "result.mp4");
  await createR2Client().send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      ContentLength: size,
      ContentType: "video/mp4",
      Body: Readable.from(body as unknown as AsyncIterable<Uint8Array>),
    }),
  );
  return process.env.R2_PUBLIC_URL!.replace(/\/$/, "") + "/" + key;
}
