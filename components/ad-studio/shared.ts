export function sample(id: string) {
  return (
    "https://cdn.nanobananavideo.net/website/gallery/" +
    id.split("-")[0] +
    "/" +
    id +
    ".mp4"
  );
}
export const pricing = process.env.NEXT_PUBLIC_PRICING_PATH || "/#pricing";
export type Copy = (en: string, zh: string) => string;
export async function api(
  path: string,
  method = "GET",
  body?: unknown,
  key?: string,
) {
  const res = await fetch("/api/ad-studio/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}
