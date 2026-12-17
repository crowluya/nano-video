const queue = "https://queue.fal.run/fal-ai/";
async function fal(path: string, body?: unknown) {
  const res = await fetch(queue + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Key " + process.env.FAL_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });
  if (!res.ok) {
    if (!body && [400, 422].includes(res.status)) return { error: true };
    throw new Error("Fal HTTP " + res.status);
  }
  return res.json();
}

export async function submit(
  path: string,
  payload: unknown,
  callback?: string,
): Promise<string> {
  const data = await fal(
    path + (callback ? "?fal_webhook=" + encodeURIComponent(callback) : ""),
    payload,
  );
  if (typeof data.request_id !== "string" || !data.request_id)
    throw new Error("Missing Fal task");
  return data.request_id;
}
export async function poll(
  app: "ffmpeg-api" | "minimax",
  task: string,
): Promise<"pending" | "failed" | Record<string, unknown>> {
  const path = app + "/requests/" + encodeURIComponent(task);
  const state = await fal(path + "/status");
  if (state.error || state.status === "FAILED") return "failed";
  if (state.status !== "COMPLETED") return "pending";
  const result = await fal(path);
  return result.error ? "failed" : result;
}
