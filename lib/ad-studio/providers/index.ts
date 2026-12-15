import { createHmac, timingSafeEqual } from "node:crypto";
import { serverUploadFile } from "@/lib/cloudflare/r2";
import { getKieClient } from "@/lib/kie/client";
import { videoRequest, kieStatus } from "./kie-video";
import { renderSequence, submitFal, falStatus } from "./fal-compose";
import { mediaKey, persist } from "./r2-persist";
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
  async submit(j, p) {
    const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
    const token = signature(j.id);
    const callback =
      token && site?.startsWith("https://")
        ? site + "/api/ad-studio/jobs/" + j.id + "/callback?token=" + token
        : undefined;
    if (j.provider === "kie") {
      const s = p.shots.find((s) => "shot:" + s.shotId === j.targetKey);
      if (!s || s.fingerprint !== j.input.fingerprint)
        throw new Error("Shot changed");
      return getKieClient().generateGeminiOmniVideo({
        ...videoRequest(p, s).request,
        callBackUrl: callback,
      });
    }
    const payload = await renderSequence(
      p,
      async (name, data, contentType) =>
        (await serverUploadFile({ data, contentType, key: mediaKey(j, name) }))
          .url,
    );
    return submitFal(payload, callback);
  },
  status: (j) =>
    j.provider === "kie"
      ? kieStatus(j.providerTaskId!)
      : falStatus(j.providerTaskId!),
  persist,
};
