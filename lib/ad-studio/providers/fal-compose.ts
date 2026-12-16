import { clipClock, matchClock } from "./mp4-clock";
import { submit, poll } from "./fal-queue";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import sharp from "sharp";
import type { AdProject } from "@/lib/db/schema";
import { selected, type ExportProgress } from "../model";
import { cloudScore, localScoreArgs, cues } from "./score";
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
  // Fal accepts exactly one visual track. The end card is its last frame.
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
export function overlay(text: string, card: boolean, w: number, h: number) {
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
export async function exportMode() {
  const mode = process.env.AD_EXPORT_MODE ?? "auto";
  if (
    mode === "cloud" ||
    (mode === "auto" &&
      (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME))
  )
    return "cloud";
  if (!["local", "auto"].includes(mode))
    throw new Error("Invalid AD_EXPORT_MODE");
  try {
    await exec(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], {
      timeout: 2500,
    });
    return "local";
  } catch (e) {
    if (["ENOENT", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? ""))
      return "cloud";
    throw e;
  }
}
function dimensions(p: AdProject) {
  const short = parseInt(p.resolution),
    long = (short * 16) / 9;
  return p.aspectRatio === "9:16" ? [short, long] : [long, short];
}
function musicPath(p: AdProject) {
  return join(process.cwd(), "public", "ads", p.timeline.music + ".mp3");
}
// The opaque card is static. Convert RGB to limited-range BT.601 once,
// averaging each 2x2 block for the planar U and V samples (I420).
function cardYuv(rgb: Buffer, width: number, height: number) {
  if (width % 2 || height % 2 || rgb.length !== width * height * 3)
    throw new Error("Invalid end card dimensions");
  const area = width * height;
  const yuv = new Uint8Array(area + area / 2);
  let u = area,
    v = area + area / 4;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      let red = 0,
        green = 0,
        blue = 0;
      for (let dy = 0; dy < 2; dy++) {
        const row = (y + dy) * width + x;
        for (let i = row; i < row + 2; i++) {
          const r = rgb[3 * i],
            g = rgb[3 * i + 1],
            b = rgb[3 * i + 2];
          red += r;
          green += g;
          blue += b;
          yuv[i] = 16 + Math.round(0.256788 * r + 0.504129 * g + 0.097906 * b);
        }
      }
      yuv[u++] =
        128 +
        Math.round((-0.148223 * red - 0.290993 * green + 0.439216 * blue) / 4);
      yuv[v++] =
        128 +
        Math.round((0.439216 * red - 0.367788 * green - 0.071427 * blue) / 4);
    }
  }
  return yuv;
}
// Fal treats a PNG as a single frame even when duration is supplied.
export async function cardVideo(
  text: string,
  w: number,
  h: number,
  seconds: number,
  scale: number,
) {
  const fps = [30, 24, 25, 20, 15, 12, 10, 5, 1].find((n) => scale % n === 0)!;
  const pixels = await sharp(await overlay(text, true, w, h))
    .removeAlpha()
    .raw()
    .toBuffer();
  const yuv = cardYuv(pixels, w, h);
  const frames = seconds * fps;
  const mod = await import("h264-mp4-encoder");
  const encoderModule = mod.default ?? mod;
  const encoder = await encoderModule.createH264MP4Encoder();
  const name = crypto.randomUUID() + ".mp4";
  try {
    encoder.outputFilename = name;
    encoder.width = w;
    encoder.height = h;
    encoder.frameRate = fps;
    encoder.speed = 10;
    encoder.quantizationParameter = 20;
    encoder.groupOfPictures = frames;
    encoder.initialize();
    for (let i = 0; i < frames; i++) encoder.addFrameYuv(yuv);
    encoder.finalize();
    return matchClock(
      Buffer.from(encoder.FS.readFile(name)),
      scale,
      seconds,
      fps,
    );
  } finally {
    const fs = encoder.FS;
    encoder.delete();
    if (fs.readdir("/").includes(name)) fs.unlink(name);
  }
}
async function cloudSequence(
  p: AdProject,
  upload: Upload,
  download: typeof mediaResponse,
  clock: typeof clipClock,
  previous?: ExportProgress,
): Promise<ExportProgress> {
  const lines = cues(p);
  const music = p.timeline.music === "off" ? undefined : musicPath(p);
  const needsScore = !!(lines.length || music);
  const items = sequence(p);
  const clips = previous?.clips.length
    ? previous.clips
    : items.filter((item) => !item.card).map((item) => item.url);
  if (p.endCardSeconds && clips.length === p.shots.length) {
    const [w, h] = dimensions(p);
    const card = items[items.length - 1];
    const video = await cardVideo(
      card.text,
      w,
      h,
      card.seconds,
      await clock(clips[0]),
    );
    const url = await upload("card.mp4", video, "video/mp4");
    // Commit the card URL before any audio downloads or mixing.
    return { mode: "cloud", clips: [...clips, url], ready: !needsScore };
  }
  if (clips.length !== items.length)
    throw new Error("Incomplete cloud clip checkpoint");
  const score = needsScore
    ? await upload(
        "score.wav",
        await cloudScore(p, lines, music, download),
        "audio/wav",
      )
    : undefined;
  return { mode: "cloud", ready: true, clips, score };
}
export function preparedInput(p: AdProject, progress: ExportProgress) {
  if (!progress.ready) throw new Error("Export preparation incomplete");
  return composeInput(p, progress.clips, progress.score);
}

// One deterministic R2 object per step. A lost worker can safely
// overwrite that object before the irreversible queue submission.
export async function prepareSequence(
  p: AdProject,
  upload: Upload,
  previous?: ExportProgress,
  download = mediaResponse,
  clock = clipClock,
): Promise<ExportProgress> {
  const mode = previous?.mode ?? (await exportMode());
  if (mode === "cloud")
    return cloudSequence(p, upload, download, clock, previous);
  const dir = await mkdtemp(join(tmpdir(), "nano-ads-"));
  const ffmpeg = (...args: string[]) =>
    exec(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-nostdin", "-loglevel", "error", "-y", ...args],
      { cwd: dir, timeout: 90000 },
    );
  const [w, h] = dimensions(p);
  const clips = [...(previous?.clips ?? [])];
  const items = sequence(p);
  const item = items[clips.length];
  try {
    if (item) {
      await writeFile(
        join(dir, "caption.png"),
        await overlay(item.text, item.card, w, h),
      );
      if (!item.card) {
        const { body } = await download(item.url);
        await writeFile(join(dir, "source.mp4"), body);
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
      return {
        mode,
        clips,
        ready:
          clips.length === items.length &&
          p.timeline.music === "off" &&
          !cues(p).length,
      };
    }
    let score: string | undefined;
    const lines = cues(p);
    const music = p.timeline.music === "off" ? undefined : musicPath(p);
    if (music || lines.length) {
      await ffmpeg(
        ...(await localScoreArgs(
          dir,
          p.targetDurationSeconds,
          lines,
          music,
          download,
        )),
      );
      score = await upload(
        "score.mp3",
        await readFile(join(dir, "score.mp3")),
        "audio/mpeg",
      );
    }
    return { mode, clips, score, ready: true };
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

export function submitFal(
  payload: ReturnType<typeof composeInput>,
  callback?: string,
) {
  return submit("ffmpeg-api/compose", payload, callback);
}
export async function falStatus(task: string) {
  const result = await poll("ffmpeg-api", task);
  if (typeof result === "string") return result;
  if (typeof result.video_url !== "string")
    throw new Error("Missing composition");
  return { url: result.video_url };
}
