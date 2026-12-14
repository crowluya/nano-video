import { IMAGE_MODEL_ID } from "@/config/image";
import { refreshImage } from "@/lib/kie/image-status";
import { taskOwner } from "@/lib/ai/task-store";
import { refreshVideo } from "@/lib/kie/video-status";
import { validSignature } from "@/lib/kie/signature";

export async function POST(req: Request) {
  const ack = Response.json({ code: 200, msg: "success" });
  const body = await req.json().catch(() => null);
  const id = body?.data?.taskId ?? body?.taskId;
  if (typeof id !== "string" || !id || id.length > 256) return ack;
  const key = process.env.KIE_WEBHOOK_HMAC_KEY;
  if (key && !validSignature(id, req.headers, key)) return ack;
  // The signature covers only the ID and timestamp. Never settle from the callback body.
  // The callback can race mapping persistence. Bound retries and acknowledge every delivery.
  for (const delay of [0, 250, 750]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const owner = await taskOwner(id);
      if (!owner) {
        if (key) continue;
        return ack;
      }
      if (owner.type === "image" && owner.model === IMAGE_MODEL_ID) {
        const result = await refreshImage(id, owner.userId, owner.model);
        if (result.isComplete) return ack;
        continue;
      }
      if (owner.type !== "video" || !owner.model) return ack;
      const result = await refreshVideo(id, owner.model, owner.userId, true);
      if (result.isComplete) return ack;
    } catch (error) {
      console.error("Kie callback reconciliation failed", id, error);
    }
  }
  console.warn("Unresolved Kie callback", id);
  return ack;
}
