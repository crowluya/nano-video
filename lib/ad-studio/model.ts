import { z } from "zod";
import { ending, target, beats } from "./duration";

export const brief = z.object({
  title: z.string().trim().min(1).max(60),
  targetDurationSeconds: target,
  endCardSeconds: ending,
  aspectRatio: z.enum(["9:16", "16:9"]),
  resolution: z.enum(["360p", "720p", "1080p"]),
  language: z.string().trim().min(1).max(30),
  product: z.object({
    images: z.array(z.string().url().max(1024)).min(1).max(6),
    brand: z.string().max(40),
    features: z.string().max(500),
    price: z.string().max(32),
    cta: z.string().max(48),
  }),
});
export const timeline = z.object({
  music: z.enum(["pulse", "dawn", "drift", "bloom", "glass", "tide", "off"]),
  captions: z.boolean(),
  safe: z.boolean(),
});
export const defaults: z.infer<typeof timeline> = {
  music: "dawn",
  captions: true,
  safe: true,
};
export const shotInput = z.object({
  shotId: z.string().uuid(),
  durationSeconds: z.number().int().min(3).max(15),
  prompt: z.string().trim().min(1).max(2000),
  subtitleText: z.string().max(80),
  selectedAssetId: z.string().uuid().nullable().optional(),
});
export const changes = z.object({
  shots: z.array(shotInput).min(1).max(40),
  timeline,
  price: z.string().max(32),
  cta: z.string().max(48),
  endCardSeconds: ending,
  revision: z.number().int(),
});
export type Brief = z.infer<typeof brief>;
export type ShotInput = z.infer<typeof shotInput>;
export interface Asset {
  id: string;
  url: string;
  fingerprint: string;
}
export interface Shot extends ShotInput {
  versions: Asset[];
  stale: boolean;
  fingerprint: string;
  beats: string[];
}
export function selected(s: Shot) {
  return s.versions.find(
    (a) => a.id === s.selectedAssetId && a.fingerprint === s.fingerprint,
  );
}
export function editShot(input: ShotInput, prior?: Shot): Shot {
  // Project-level source images, aspect ratio and resolution are immutable.
  const fingerprint = JSON.stringify([
    input.durationSeconds,
    input.prompt.trim(),
  ]);
  const versions = prior?.versions ?? [];
  const selectedAssetId =
    input.selectedAssetId === undefined
      ? prior?.selectedAssetId
      : input.selectedAssetId;
  if (selectedAssetId && !versions.some((a) => a.id === selectedAssetId))
    throw new AdError(400, "Unknown asset");
  return {
    ...input,
    selectedAssetId,
    versions,
    fingerprint,
    beats: beats(input.durationSeconds),
    stale:
      !!selectedAssetId &&
      !versions.some(
        (a) => a.id === selectedAssetId && a.fingerprint === fingerprint,
      ),
  };
}
export class AdError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function subtitles(
  shots: Pick<Shot, "durationSeconds" | "subtitleText">[],
) {
  const timestamp = (seconds: number) =>
    new Date(seconds * 1000).toISOString().slice(11, 19) + ",000";
  let seconds = 0;
  const cues: string[] = [];
  for (const shot of shots) {
    const start = seconds;
    seconds += shot.durationSeconds;
    const text = shot.subtitleText.trim().replace(/[\r\n]+/g, " ");
    if (text)
      cues.push(
        [
          cues.length + 1,
          timestamp(start) + " --> " + timestamp(seconds),
          text,
        ].join("\r\n"),
      );
  }
  return cues.join("\r\n\r\n");
}

export interface ExportProgress {
  mode: "local" | "cloud";
  clips: string[];
  score?: string;
  ready: boolean;
}
