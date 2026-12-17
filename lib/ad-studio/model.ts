import { z } from "zod";
import { ending, target, beats } from "./duration";

import { templateIds } from "./templates";
import { calculateImageCredits, IMAGE_MODEL_ID } from "@/config/image";
export const KEYFRAME_CREDITS = calculateImageCredits(IMAGE_MODEL_ID, "2K");
export const briefFields = z.object({
  title: z.string().trim().min(1).max(60),
  targetDurationSeconds: target,
  endCardSeconds: ending,
  aspectRatio: z.enum(["9:16", "16:9"]),
  resolution: z.enum(["360p", "720p", "1080p"]),
  language: z.string().trim().min(1).max(30),
  product: z.object({
    templateId: z.enum(templateIds).optional(),
    keyframes: z.boolean().optional(),
    images: z.array(z.string().url().max(1024)).min(1).max(6),
    brand: z.string().max(40),
    features: z.string().max(500),
    price: z.string().max(32),
    cta: z.string().max(48),
  }),
});
export const brief = briefFields.refine(
  (p) => p.targetDurationSeconds - p.endCardSeconds >= 3,
  { path: ["endCardSeconds"], message: "Leave at least 3s of footage" },
);
export const TTS_SHOT_CREDITS = 2;
export const VOICE_PRESETS = [
  "off",
  "en_female_warm",
  "en_male_trust",
  "en_female_bright",
  "zh_female_promo",
  "zh_male_steady",
  "zh_female_soft",
] as const;
export type Voice = (typeof VOICE_PRESETS)[number];
export function defaultVoice(language: string): Voice {
  if (/^(zh\b|Chinese|中文|汉语)/i.test(language)) return "zh_female_promo";
  if (/^(en\b|English|英语)/i.test(language)) return "en_female_warm";
  return "off";
}
// Keep language_boost on auto. Use the warm voice when no preset matches.
export function narrationVoice(language: string) {
  const preset = defaultVoice(language);
  return preset === "off" ? "en_female_warm" : preset;
}
export const timeline = z.object({
  voice: z.enum(VOICE_PRESETS).default("off"),
  music: z.enum(["pulse", "dawn", "drift", "bloom", "glass", "tide", "off"]),
  captionPosition: z.enum(["center", "lower"]).optional(),
  captions: z.boolean(),
  safe: z.boolean(),
});
export const defaults: z.infer<typeof timeline> = {
  voice: "off",
  music: "dawn",
  captionPosition: "lower",
  captions: false,
  safe: true,
};
export const packagingDirection =
  "For printed or branded bottles, cans and packaging, keep the original label and logo legible and unchanged. Favor a front-facing slow axial push-in, a moving light sweep or a steady hand presentation. Without a real side view, no 360 orbit, wide side arc or side spin.";

export const shotInput = z.object({
  shotId: z.string().uuid(),
  durationSeconds: z.number().int().min(3).max(15),
  prompt: z.string().trim().min(1).max(2000),
  sceneSummary: z.string().max(240).optional(),
  keyframePrompt: z.string().max(2000).optional(),
  selectedKeyframeId: z.string().uuid().nullable().optional(),
  subtitleText: z.string().max(80),
  voiceoverText: z.string().max(300).optional(),
  selectedVoiceoverId: z.string().uuid().nullable().optional(),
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
export interface AudioAsset extends Asset {
  durationMs: number;
}
export interface Shot extends ShotInput {
  keyframeFingerprint?: string;
  keyframeVersions?: Asset[];
  voiceoverVersions?: AudioAsset[];
  versions: Asset[];
  stale: boolean;
  fingerprint: string;
  beats: string[];
}
// Derive validity on read, including after a project-wide voice change.
export function voiceFingerprint(s: ShotInput, voice: Voice) {
  const text = s.voiceoverText?.trim();
  return voice && voice !== "off" && text
    ? JSON.stringify([voice, text])
    : undefined;
}
export function selectedVoiceover(s: Shot, voice: Voice) {
  const fp = voiceFingerprint(s, voice);
  return fp
    ? s.voiceoverVersions?.find(
        (v) => v.id === s.selectedVoiceoverId && v.fingerprint === fp,
      )
    : undefined;
}
export function overlongVoice(s: Shot, voice: Voice) {
  const audio = selectedVoiceover(s, voice);
  return !!audio && audio.durationMs > s.durationSeconds * 1000;
}
export function needsVoiceover(s: Shot, voice: Voice) {
  return !!voiceFingerprint(s, voice) && !selectedVoiceover(s, voice);
}
export function framePrompt(s: ShotInput) {
  return s.keyframePrompt?.trim() || s.prompt.trim();
}
export function selectedKeyframe(s: Shot) {
  return s.keyframeVersions?.find(
    (a) => a.id === s.selectedKeyframeId && a.fingerprint === framePrompt(s),
  );
}
export function selected(s: Shot) {
  return s.versions.find(
    (a) => a.id === s.selectedAssetId && a.fingerprint === s.fingerprint,
  );
}
export function editShot(input: ShotInput, prior?: Shot): Shot {
  // Project-level source images, aspect ratio and resolution are immutable.
  const keyframeVersions = prior?.keyframeVersions ?? [];
  const keyframePrompt = input.keyframePrompt ?? prior?.keyframePrompt;
  const keyframeFingerprint = framePrompt({ ...input, keyframePrompt });
  const frameId =
    input.selectedKeyframeId === undefined
      ? prior?.selectedKeyframeId
      : input.selectedKeyframeId;
  const frame = keyframeVersions.find((a) => a.id === frameId);
  if (frameId && !frame) throw new AdError(400, "Unknown keyframe");
  const selectedKeyframeId =
    frame?.fingerprint === keyframeFingerprint ? frame.id : null;
  const fingerprint = JSON.stringify([
    input.durationSeconds,
    input.prompt.trim(),
    ...(selectedKeyframeId ? [selectedKeyframeId] : []),
  ]);
  const versions = prior?.versions ?? [];
  const selectedAssetId =
    input.selectedAssetId === undefined
      ? prior?.selectedAssetId
      : input.selectedAssetId;
  if (selectedAssetId && !versions.some((a) => a.id === selectedAssetId))
    throw new AdError(400, "Unknown asset");
  const voiceoverVersions = prior?.voiceoverVersions ?? [];
  const selectedVoiceoverId =
    input.selectedVoiceoverId === undefined
      ? prior?.selectedVoiceoverId
      : input.selectedVoiceoverId;
  if (
    selectedVoiceoverId &&
    !voiceoverVersions.some((a) => a.id === selectedVoiceoverId)
  )
    throw new AdError(400, "Unknown voiceover");
  return {
    ...input,
    sceneSummary: input.sceneSummary ?? prior?.sceneSummary,
    keyframePrompt,
    keyframeFingerprint,
    keyframeVersions,
    selectedKeyframeId,
    voiceoverText: input.voiceoverText ?? prior?.voiceoverText ?? "",
    voiceoverVersions,
    selectedVoiceoverId,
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
