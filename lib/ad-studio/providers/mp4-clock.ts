import { GetObjectCommand } from "@aws-sdk/client-s3";
import { createR2Client } from "@/lib/cloudflare/r2-client";

// ISO BMFF box sizes include their own header. The selected clips are short
// (<512 MiB), so any extended size must still fit in a safe JS integer.
function* boxes(buf: Buffer) {
  for (let offset = 0; offset + 8 <= buf.length; ) {
    const size = buf.readUInt32BE(offset);
    const header = size === 1 ? 16 : 8;
    // Zero size consumes the rest of the file. Do not interpret bytes from
    // a subsequent range as sibling boxes after a terminal mdat.
    const type = buf.toString("ascii", offset + 4, offset + 8);
    if (offset + header > buf.length || buf.readUInt32BE(offset + 4) === 0)
      throw new Error("Invalid MP4 box");
    const length =
      size === 1
        ? Number(buf.readBigUInt64BE(offset + 8))
        : size || buf.length - offset;
    if (!Number.isSafeInteger(length) || length < header)
      throw new Error("Invalid MP4 box");
    yield {
      type,
      toEnd: size === 0,
      data: buf.subarray(offset + header, offset + length),
      offset,
      length,
      complete: offset + length <= buf.length,
    };
    offset += length;
  }
}
function child(buf: Buffer, type: string) {
  for (const b of boxes(buf)) if (b.type === type && b.complete) return b.data;
  throw new Error("Missing MP4 " + type);
}
function videoHeader(movie: Buffer) {
  for (const b of boxes(movie)) {
    if (b.type !== "trak") continue;
    const media = child(b.data, "mdia");
    if (child(media, "hdlr").toString("ascii", 8, 12) === "vide") return media;
  }
  throw new Error("Missing video track");
}
type RangeRead = (offset: number) => Promise<Buffer>;
export async function readClock(read: RangeRead) {
  // A large mdat is skipped by size, even in a non-faststart MP4.
  let offset = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const data = await read(offset);
    let next = 0;
    for (const box of boxes(data)) {
      if (box.type === "moov") {
        if (!box.complete) {
          if (box.offset === 0) throw new Error("MP4 metadata too large");
          next = box.offset;
          break;
        }
        const mdhd = child(videoHeader(box.data), "mdhd");
        const rate = mdhd.readUInt32BE(mdhd[0] === 1 ? 20 : 12);
        if (rate < 1 || rate > 10000000) throw new Error("Invalid video clock");
        return rate;
      }
      if (box.toEnd) throw new Error("Missing MP4 metadata");
      next = box.offset + box.length;
    }
    if (!next || offset + next > 512 * 1024 * 1024) break;
    offset += next;
  }
  throw new Error("Missing MP4 metadata");
}
export async function clipClock(url: string) {
  const prefix = process.env.R2_PUBLIC_URL?.replace(/\/$/, "") + "/";
  if (!url.startsWith(prefix + "ad-studio/"))
    throw new Error("Unknown clip origin");
  const client = createR2Client();
  return readClock(async (offset) => {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: url.slice(prefix.length),
        Range: `bytes=${offset}-${offset + 262143}`,
      }),
    );
    if (!res.Body || !res.ContentLength || res.ContentLength > 262144) {
      if (res.Body && "destroy" in res.Body) res.Body.destroy();
      throw new Error("Invalid clip metadata range");
    }
    return Buffer.from(await res.Body.transformToByteArray());
  });
}

// Fal concatenates packets in the first video's time base. Rescale only
// the generated card's single constant-rate video track. Movie and track
// durations are expressed in the movie clock, which stays unchanged.
export function matchClock(
  card: Buffer,
  scale: number,
  seconds: number,
  fps: number,
) {
  const media = videoHeader(child(card, "moov"));
  const header = child(media, "mdhd");
  const timing = child(child(child(media, "minf"), "stbl"), "stts");
  if (
    header[0] !== 0 ||
    timing.readUInt32BE(4) !== 1 ||
    timing.readUInt32BE(8) !== fps * seconds ||
    scale % fps !== 0
  )
    throw new Error("Unexpected card encoding");
  header.writeUInt32BE(scale, 12);
  header.writeUInt32BE(scale * seconds, 16);
  timing.writeUInt32BE(scale / fps, 12);
  return card;
}
