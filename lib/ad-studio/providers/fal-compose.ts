import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import sharp from "sharp";
import type { AdProject } from "@/lib/db/schema";
import { selected } from "../model";
import { mediaResponse } from "./r2-persist";

const exec = promisify(execFile);
export function sequence(p: AdProject) {
  const items = p.shots.map((s) => ({
    seconds: s.durationSeconds,
    url: selected(s)!.url,
    text: p.timeline.captions ? s.subtitleText : "",
    card: false,
    muted: true,
  }));
  if (p.endCardSeconds)
    items.push({
      seconds: p.endCardSeconds,
      url: "",
      text: [p.product.brand || p.title, p.product.price, p.product.cta]
        .filter(Boolean)
        .join("\n"),
      card: true,
      muted: true,
    });
  let offset = 0;
  return items.map((item) => {
    const timestamp = offset;
    offset += item.seconds * 1000;
    return { ...item, timestamp, duration: item.seconds * 1000 };
  });
}
export function composeInput(p: AdProject, clips: string[], music?: string) {
  // Fal accepts just one visual track. Source audio and PNG overlays have
  // already been flattened by renderSequence before building this payload.
  const frames = sequence(p).map(({ timestamp, duration }, i) => ({
    timestamp,
    duration,
    url: clips[i],
  }));
  if (frames.length !== clips.length) throw new Error("Missing segment");
  const tracks = [{ id: "ad", type: "video", keyframes: frames }];
  if (music)
    tracks.push({
      id: "score",
      type: "audio",
      keyframes: [
        { timestamp: 0, duration: p.targetDurationSeconds * 1000, url: music },
      ],
    });
  return { tracks };
}
export function wrapCaption(text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let chars = Array.from(paragraph.trim());
    while (chars.length > width) {
      const space = chars.slice(0, width + 1).lastIndexOf(" ");
      const cut = space >= width / 3 ? space : width;
      lines.push(chars.slice(0, cut).join("").trim());
      chars = chars.slice(cut);
      if (chars[0] === " ") chars.shift();
    }
    if (chars.length) lines.push(chars.join(""));
  }
  return lines;
}
function overlay(text: string, card: boolean, w: number, h: number) {
  const lines = wrapCaption(text, w < h ? 19 : 32);
  const size = Math.round(Math.min(w, h) * 0.066);
  const y = (card ? 0.48 : 0.73) * h - (lines.length - 1) * size * 0.64;
  const labels = lines
    .map((line, i) => {
      const clean = line
        .replace(/[\x00-\x1f]/g, "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      const px = Math.min(
        size,
        Math.floor(
          (w * 0.76) /
            Math.max(
              1,
              Array.from(line).reduce(
                (n, c) => n + (/^[ -~]$/.test(c) ? 0.64 : 1),
                0,
              ),
            ),
        ),
      );
      return `<text x="50%" y="${y + i * size * 1.28}" font-size="${px}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="${card && i === 0 ? "#fadc69" : "white"}">${clean}</text>`;
    })
    .join("");
  const rect = card
    ? `<rect width="100%" height="100%" fill="#12202e"/>`
    : lines.length
      ? `<rect x="8%" y="${y - size * 1.1}" width="84%" height="${size * (lines.length * 1.28 + 0.34)}" rx="8" fill="#101519" opacity=".76"/>`
      : "";
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${rect}${labels}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}
export type Upload = (
  name: string,
  data: Buffer,
  type: string,
) => Promise<string>;
export async function renderSequence(p: AdProject, upload: Upload) {
  const dir = await mkdtemp(join(tmpdir(), "nano-ads-"));
  const ffmpeg = (...args: string[]) =>
    exec(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-nostdin", "-loglevel", "error", "-y", ...args],
      { cwd: dir, timeout: 90000 },
    );
  const short = parseInt(p.resolution),
    long = (short * 16) / 9;
  const [w, h] = p.aspectRatio === "9:16" ? [short, long] : [long, short];
  const clips: string[] = [];
  try {
    for (const item of sequence(p)) {
      await writeFile(
        join(dir, "caption.png"),
        await overlay(item.text, item.card, w, h),
      );
      if (!item.card) {
        const { body } = await mediaResponse(item.url);
        await writeFile(
          join(dir, "source.mp4"),
          body as unknown as AsyncIterable<Uint8Array>,
        );
      }
      const source = item.card
        ? ["-loop", "1", "-i", "caption.png"]
        : [
            "-protocol_whitelist",
            "file",
            "-f",
            "mov",
            "-i",
            "source.mp4",
            "-i",
            "caption.png",
            "-filter_complex",
            `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,tpad=stop_mode=clone:stop_duration=2[bg];[bg][1:v]overlay=0:0`,
          ];
      await ffmpeg(
        ...source,
        "-t",
        String(item.seconds),
        "-an",
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "clip.mp4",
      );
      clips.push(
        await upload(
          "clip-" + clips.length + ".mp4",
          await readFile(join(dir, "clip.mp4")),
          "video/mp4",
        ),
      );
    }
    let score: string | undefined;
    if (p.timeline.music !== "off") {
      const file = join(
        process.cwd(),
        "public",
        "ads",
        p.timeline.music + ".mp3",
      );
      await ffmpeg(
        "-stream_loop",
        "-1",
        "-i",
        file,
        "-t",
        String(p.targetDurationSeconds),
        "-af",
        "afade=t=out:st=" + (p.targetDurationSeconds - 1) + ":d=1",
        "-ar",
        "44100",
        "-ac",
        "2",
        "score.mp3",
      );
      score = await upload(
        "score.mp3",
        await readFile(join(dir, "score.mp3")),
        "audio/mpeg",
      );
    }
    return composeInput(p, clips, score);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

const queue = "https://queue.fal.run/fal-ai/ffmpeg-api";
async function fal(path: string, body?: unknown) {
  const res = await fetch(queue + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Key " + process.env.FAL_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });
  if (!res.ok) {
    if (!body && [400, 422].includes(res.status)) return { error: true };
    throw new Error("Fal HTTP " + res.status);
  }
  return res.json();
}
export async function submitFal(
  payload: ReturnType<typeof composeInput>,
  callback?: string,
): Promise<string> {
  const data = await fal(
    "/compose" +
      (callback ? "?fal_webhook=" + encodeURIComponent(callback) : ""),
    payload,
  );
  if (typeof data.request_id !== "string") throw new Error("Missing Fal task");
  return data.request_id;
}
export async function falStatus(task: string) {
  const path = "/requests/" + encodeURIComponent(task);
  const state = await fal(path + "/status");
  if (state.error || state.status === "FAILED") return "failed" as const;
  if (state.status !== "COMPLETED") return "pending" as const;
  const result = await fal(path);
  if (result.error) return "failed" as const;
  if (typeof result.video_url !== "string")
    throw new Error("Missing composition");
  return { url: result.video_url as string };
}
