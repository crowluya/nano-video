import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { videoSchema, MAX_INLINE_BYTES } from "@/lib/kie/omni";
import { submitGeneration } from "@/lib/ai/submit";

export async function POST(req: Request) {
  const userId = (await getSession())?.user.id;
  if (!userId) return apiResponse.unauthorized();
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_INLINE_BYTES)
    return apiResponse.error("Use direct upload for larger images", 413);
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return apiResponse.badRequest("Invalid JSON");
  }
  const parsed = videoSchema(userId).safeParse(payload);
  if (!parsed.success)
    return apiResponse.badRequest(
      "Unsupported video model or invalid parameters or images",
    );
  return submitGeneration(req, userId, { type: "video", input: parsed.data });
}
