import { createR2Client } from "@/lib/cloudflare/r2-client";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ipaddr from "ipaddr.js";
import { decodeMp3, RATE } from "./audio";
import type { AdJob } from "@/lib/db/schema";

export function mediaKey(j: AdJob, file: string) {
  return `ad-studio/${j.userId}/${j.projectId}/${j.id}-${file}`;
}
export const tempPrefix = (id: string) => "ad-studio-tmp/" + id + "/";
export async function cleanupExport(id: string, client = createR2Client()) {
  const Prefix = tempPrefix(id),
    Bucket = process.env.R2_BUCKET_NAME;
  const list = await client.send(new ListObjectsV2Command({ Bucket, Prefix }));
  // The sequence is capped at 40 shots, one end card and one score.
  const Objects = (list.Contents ?? []).flatMap(({ Key }) =>
    Key?.startsWith(Prefix) ? [{ Key }] : [],
  );
  if (!Objects.length) return;
  const removed = await client.send(
    new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }),
  );
  if (removed.Errors?.length || list.IsTruncated)
    throw new Error("Incomplete temporary export cleanup");
}

const MAX_MEDIA_BYTES = 512 * 1024 * 1024;
export async function mediaTarget(
  source: string,
  resolve = (host: string) => lookup(host, { all: true }),
) {
  const url = new URL(source);
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    /(^|\.)(localhost|local|internal)$/i.test(host)
  )
    throw new Error("Invalid media source");
  const family = isIP(host);
  const answers = family ? [{ address: host, family }] : await resolve(host);
  if (
    !answers.length ||
    answers.some(({ address }) => ipaddr.process(address).range() !== "unicast")
  )
    throw new Error("Non-public media address");
  return { url, endpoint: answers.find((a) => a.family === 4) ?? answers[0] };
}

// Validate all DNS answers and bind the connection to the approved address.
// Retain the original hostname for TLS verification. Never follow redirects.
export async function mediaResponse(source: string) {
  const { url, endpoint } = await mediaTarget(source);
  const res = await new Promise<IncomingMessage>((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        family: endpoint.family,
        lookup: (_host, _options, cb) =>
          cb(null, endpoint.address, endpoint.family),
        signal: AbortSignal.timeout(40000),
      },
      resolve,
    ).on("error", reject);
  });
  const length = res.headers["content-length"];
  const size = length === undefined ? undefined : Number(length);
  if (
    res.statusCode !== 200 ||
    (size !== undefined &&
      (!Number.isSafeInteger(size) || size < 1 || size > MAX_MEDIA_BYTES))
  ) {
    res.destroy();
    throw new Error("Invalid media response " + res.statusCode);
  }
  return { body: boundedBody(res, size), size };
}

export async function* boundedBody(
  stream: AsyncIterable<Uint8Array>,
  size?: number,
  limit = MAX_MEDIA_BYTES,
) {
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.byteLength;
    if (bytes > limit || (size !== undefined && bytes > size))
      throw new Error("Media exceeds size limit");
    yield chunk;
  }
  if (!bytes || (size !== undefined && size !== bytes))
    throw new Error("Empty or incomplete media");
}

// R2 PUT requires a length. Stream known sizes immediately and spool chunked
// responses to a bounded, private temporary file instead of buffering in RAM.
export async function withSizedBody<T>(
  { body, size }: Awaited<ReturnType<typeof mediaResponse>>,
  send: (stream: Readable, length: number) => Promise<T>,
) {
  if (size !== undefined) {
    const stream = Readable.from(body, { objectMode: false });
    try {
      return await send(stream, size);
    } finally {
      stream.destroy();
    }
  }
  const dir = await mkdtemp(join(tmpdir(), "ad-media-"));
  const path = join(dir, "media.mp4");
  try {
    await writeFile(path, body);
    const { size } = await stat(path);
    const stream = createReadStream(path);
    try {
      return await send(stream, size);
    } finally {
      stream.destroy();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const AUDIO_LIMIT = 25 * 1024 * 1024;
export async function audioBytes(source: string, download = mediaResponse) {
  const { body, size } = await download(source);
  const chunks: Buffer[] = [];
  for await (const chunk of boundedBody(body, size, AUDIO_LIMIT))
    chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
export async function persistSpeech(
  j: AdJob,
  url: string,
  durationMs?: number,
  download = mediaResponse,
  client = createR2Client(),
) {
  const key = mediaKey(j, "voiceover.mp3");
  const data = await audioBytes(url, download);
  const audio = await decodeMp3(data);
  if (audio.rate !== RATE) throw new Error("Unexpected speech sample rate");
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      ContentType: "audio/mpeg",
      ContentLength: data.length,
      Body: data,
    }),
  );
  return {
    url: process.env.R2_PUBLIC_URL!.replace(/\/$/, "") + "/" + key,
    durationMs: durationMs ?? audio.durationMs,
  };
}
export async function persist(j: AdJob, url: string, durationMs?: number) {
  if (j.kind === "shot_tts") return persistSpeech(j, url, durationMs);
  const key = mediaKey(j, "result.mp4");
  await withSizedBody(await mediaResponse(url), (Body, ContentLength) =>
    createR2Client().send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        ContentLength,
        ContentType: "video/mp4",
        Body,
      }),
    ),
  );
  return process.env.R2_PUBLIC_URL!.replace(/\/$/, "") + "/" + key;
}
