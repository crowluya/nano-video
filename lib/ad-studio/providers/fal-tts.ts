import { z } from "zod";
import { voiceFingerprint, type Voice } from "../model";
import type { AdJob, AdProject } from "@/lib/db/schema";
import { submit, poll } from "./fal-queue";

const ids: Record<Exclude<Voice, "off">, string> = {
  en_female_warm: "English_Graceful_Lady",
  en_male_trust: "English_Trustworthy_Man",
  en_female_bright: "English_Upbeat_Woman",
  zh_female_promo: "Chinese (Mandarin)_Sweet_Lady",
  zh_male_steady: "Chinese (Mandarin)_Reliable_Executive",
  zh_female_soft: "Chinese (Mandarin)_Gentle_Senior",
};
export function speechInput(j: AdJob, p: AdProject) {
  const shot = p.shots.find((s) => "tts:" + s.shotId === j.targetKey);
  const voice = p.timeline.voice;
  if (
    !shot ||
    voice === "off" ||
    !j.input.fingerprint ||
    voiceFingerprint(shot, voice) !== j.input.fingerprint
  )
    throw new Error("Voiceover changed");
  return {
    text: shot.voiceoverText!.trim(),
    voice_setting: { voice_id: ids[voice] },
    audio_setting: {
      format: "mp3",
      sample_rate: 24000,
      bitrate: 128000,
      channel: 1,
    },
    language_boost: "auto",
    output_format: "url",
  };
}
export function submitSpeech(j: AdJob, p: AdProject, callback?: string) {
  return submit("minimax/speech-02-turbo", speechInput(j, p), callback);
}
export async function speechStatus(task: string) {
  const result = await poll("minimax", task);
  if (typeof result === "string") return result;
  const { audio, duration_ms } = z
    .object({
      audio: z.object({ url: z.string().url() }),
      duration_ms: z.number().int().positive().nullish(),
    })
    .parse(result);
  return { url: audio.url, durationMs: duration_ms ?? undefined };
}
