import { apiResponse } from "@/lib/api-response";
import { getSession } from "@/lib/auth/server";
import { imageSchema } from "@/lib/kie/image";
import { submitGeneration } from "@/lib/ai/submit";
export async function POST(req: Request) {
  const parsed = imageSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return apiResponse.badRequest(parsed.error.issues[0].message);
  const userId = (await getSession())?.user.id;
  if (!userId) return apiResponse.unauthorized();
  return submitGeneration(req, userId, { type: "image", input: parsed.data });
}
