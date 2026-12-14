import { createHmac, timingSafeEqual } from "node:crypto";
export function validSignature(
  id: string,
  headers: Headers,
  key: string,
  now = Date.now(),
) {
  const timestamp = headers.get("X-Webhook-Timestamp") ?? "";
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300
  )
    return false;
  const expected = createHmac("sha256", key)
    .update(id + "." + timestamp)
    .digest("base64");
  const signature = Buffer.from(headers.get("X-Webhook-Signature") ?? "");
  return (
    signature.length === expected.length &&
    timingSafeEqual(signature, Buffer.from(expected))
  );
}
