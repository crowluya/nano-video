import { createHmac, timingSafeEqual } from "node:crypto";
import { serverUploadFile } from "@/lib/cloudflare/r2";
import { getKieClient } from "@/lib/kie/client";
import { submitSpeech, speechStatus } from "./fal-tts";
import { framePrompt } from "../model";
import { frameRequest, videoRequest, kieStatus } from "./kie-video";
import {
  prepareSequence,
  preparedInput,
  submitFal,
  falStatus,
} from "./fal-compose";
import { cleanupExport, tempPrefix, persist } from "./r2-persist";
import type { Provider } from "../reconcile";

function signature(id: string) {
  const key = process.env.AD_CALLBACK_SECRET || process.env.CRON_SECRET;
  return key
    ? createHmac("sha256", key)
        .update("ads/" + id)
        .digest("hex")
    : "";
}
export function verifyCallback(id: string, token: string) {
  const expected = Buffer.from(signature(id)),
    received = Buffer.from(token);
  return (
    !!expected.length &&
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
}
export const provider: Provider = {
  async prepare(j, p) {
    return prepareSequence(
      p,
      async (name, data, contentType) =>
        (
          await serverUploadFile({
            data,
            contentType,
            key: tempPrefix(j.id) + name,
          })
        ).url,
      j.input.preparation,
    );
  },
  cleanup: (id) => cleanupExport(id),
  async submit(j, p) {
    const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
    const token = signature(j.id);
    const callback =
      token && site?.startsWith("https://")
        ? site + "/api/ad-studio/jobs/" + j.id + "/callback?token=" + token
        : undefined;
    if (j.kind === "shot_tts") return submitSpeech(j, p, callback);
    if (j.kind === "shot_keyframe") {
      const s = p.shots.find((s) => "frame:" + s.shotId === j.targetKey);
      if (!s || framePrompt(s) !== j.input.fingerprint)
        throw new Error("Keyframe changed");
      return getKieClient().generateNanoBananaImage({
        ...frameRequest(p, s),
        callBackUrl: callback,
      });
    }
    if (j.kind === "shot_video") {
      const s = p.shots.find((s) => "shot:" + s.shotId === j.targetKey);
      if (!s || s.fingerprint !== j.input.fingerprint)
        throw new Error("Shot changed");
      return getKieClient().generateGeminiOmniVideo({
        ...videoRequest(p, s).request,
        callBackUrl: callback,
      });
    }
    if (!j.input.preparation) throw new Error("Export was not prepared");
    const payload = preparedInput(p, j.input.preparation);
    return submitFal(payload, callback);
  },
  status: (j) =>
    j.kind === "shot_tts"
      ? speechStatus(j.providerTaskId!)
      : j.kind === "shot_video" || j.kind === "shot_keyframe"
        ? kieStatus(j.providerTaskId!)
        : falStatus(j.providerTaskId!),
  persist,
};
