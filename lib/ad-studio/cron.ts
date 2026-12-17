import { timingSafeEqual } from "node:crypto";
import { reconcile, type Provider } from "./reconcile";
export function health() {
  return Response.json({ ok: true, status: "healthy" });
}
export async function cron(req: Request, provider: Provider) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (
    !secret ||
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    return Response.json({ ok: false }, { status: 401 });
  return Response.json({ ok: true, checked: await reconcile(provider) });
}
