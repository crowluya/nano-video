import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AdProject } from "@/lib/db/schema";
import { selectedVoiceover } from "../model";
import { decodeMp3, RATE, wave } from "./audio";
import { audioBytes, type mediaResponse } from "./r2-persist";

export function cues(p: AdProject) {
  let start = 0;
  return p.shots.flatMap((s) => {
    const asset = selectedVoiceover(s, p.timeline.voice);
    const at = start;
    start += s.durationSeconds;
    return asset ? [{ at, seconds: s.durationSeconds, url: asset.url }] : [];
  });
}
type Cues = ReturnType<typeof cues>;
// Only a few downloads and decoders are live at once.
async function eachCue(
  lines: Cues,
  download: typeof mediaResponse,
  consume: (data: Buffer, index: number) => Promise<void>,
) {
  for (let i = 0; i < lines.length; i += 4) {
    const results = await Promise.allSettled(
      lines
        .slice(i, i + 4)
        .map(async (line, j) =>
          consume(await audioBytes(line.url, download), i + j),
        ),
    );
    const error = results.find((r) => r.status === "rejected");
    if (error) throw error.reason;
  }
}
export async function cloudScore(
  p: AdProject,
  lines: Cues,
  music: string | undefined,
  download: typeof mediaResponse,
) {
  const samples = new Float32Array(RATE * p.targetDurationSeconds);
  if (music) {
    const { pcm, rate } = await decodeMp3(await readFile(music));
    if (rate !== RATE) throw new Error("Invalid music rate");
    const gain = lines.length ? 0.18 : 1;
    for (let i = 0; i < samples.length; i++)
      samples[i] = pcm[i % pcm.length] * gain;
  }
  await eachCue(lines, download, async (data, i) => {
    const { pcm, rate } = await decodeMp3(data);
    if (rate !== RATE) throw new Error("Invalid voice rate");
    const { at, seconds } = lines[i];
    const size = Math.min(seconds * RATE, pcm.length);
    for (let n = 0; n < size; n++) samples[at * RATE + n] += pcm[n];
  });
  return wave(samples);
}
export async function localScoreArgs(
  dir: string,
  seconds: number,
  lines: Cues,
  music: string | undefined,
  download: typeof mediaResponse,
) {
  const args: string[] = [],
    filters: string[] = [];
  await eachCue(lines, download, (data, i) =>
    writeFile(join(dir, i + ".mp3"), data),
  );
  for (const [i, line] of lines.entries()) {
    args.push("-protocol_whitelist", "file", "-f", "mp3", "-i", i + ".mp3");
    filters.push(
      `[${i}:a]atrim=0:${line.seconds},asetpts=PTS-STARTPTS,adelay=${line.at * 1000}:all=1[v${i}]`,
    );
  }
  if (music) {
    args.push("-stream_loop", "-1", "-i", music);
    filters.push(
      `[${lines.length}:a]volume=${lines.length ? 0.18 : 1}[v${lines.length}]`,
    );
  }
  const labels = filters.map((_, i) => `[v${i}]`).join("");
  filters.push(
    labels +
      `amix=inputs=${filters.length}:normalize=0,apad,atrim=0:${seconds},alimiter=limit=0.97:level=0:latency=1,afade=t=out:st=${seconds - 1}:d=1`,
  );
  return [
    ...args,
    "-filter_complex",
    filters.join(";"),
    "-t",
    String(seconds),
    "-ar",
    "44100",
    "-ac",
    "2",
    "score.mp3",
  ];
}
