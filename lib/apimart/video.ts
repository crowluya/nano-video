import { z } from "zod";

const API_BASE = "https://api.apimart.ai/v1";
const MAX_IMAGE_BYTES = 10_000_000;
const TASK_PREFIX = "apimart:";

const publicUrl = z.string().url().regex(/^https?:\/\//i);
const submitResponse = z.object({
  code: z.literal(200),
  data: z.array(z.object({ task_id: z.string().regex(/^[\w-]+$/) })).nonempty(),
});
const statusResponse = z.object({
  code: z.literal(200),
  data: z.object({
    id: z.string(),
    status: z.enum(["submitted", "pending", "processing", "completed", "failed", "cancelled"]),
    result: z.object({
      videos: z.array(z.object({ url: z.array(publicUrl) })),
    }).nullish(),
    error: z.object({
      code: z.union([z.string(), z.number()]).nullish(),
      message: z.string().nullish(),
    }).nullish(),
  }),
});

export function parseAPIMartImage(dataUrl: string): File | undefined {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || Buffer.byteLength(match[2], "base64") > MAX_IMAGE_BYTES) return;

  const format = match[1] === "jpg" ? "jpeg" : match[1];
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length === 0) return;

  return new File([bytes], `input-image.${format}`, { type: `image/${format}` });
}

export function getAPIMartTaskId(taskId: string): string | undefined {
  if (taskId.startsWith(TASK_PREFIX)) return taskId.slice(TASK_PREFIX.length);
}

class APIMartRequestError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

export class APIMartVideoClient {
  constructor(private readonly apiKey: string) {}

  private async request<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.apiKey}`);

    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(init.method === "POST" ? 25_000 : 10_000),
    }).catch((error: unknown) => {
      const message = error instanceof Error && error.name === "TimeoutError"
        ? "APIMart request timed out"
        : "APIMart request could not reach the upstream API";
      throw new APIMartRequestError(message, true);
    });

    if (!response.ok) {
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new APIMartRequestError(`APIMart request failed (HTTP ${response.status})`, retryable);
    }

    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new APIMartRequestError("APIMart returned an unexpected response");
    return parsed.data;
  }

  async generateVeoVideo(input: {
    prompt: string;
    aspectRatio: "16:9" | "9:16";
    images: File[];
    generationType?: "frame" | "reference";
  }): Promise<string> {
    const imageUrls = await Promise.all(input.images.map(async (image) => {
      const body = new FormData();
      body.set("file", image);
      const upload = await this.request("/uploads/images?retention_days=3", z.object({ url: publicUrl }), {
        method: "POST",
        body,
      });
      return upload.url;
    }));

    const response = await this.request("/videos/generations", submitResponse, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "veo3.1-fast",
        prompt: input.prompt,
        duration: 8,
        resolution: "720p",
        aspect_ratio: input.aspectRatio,
        generation_type: input.generationType,
        image_urls: imageUrls.length ? imageUrls : undefined,
      }),
    });

    return `${TASK_PREFIX}${response.data[0].task_id}`;
  }

  async getVideoStatus(taskId: string): Promise<{
    status: "pending" | "processing" | "success" | "failed";
    resultUrls?: string[];
    errorMessage?: string;
    errorCode?: string;
  }> {
    try {
      const { data } = await this.request(`/tasks/${encodeURIComponent(taskId)}`, statusResponse);
      if (data.id !== taskId) throw new APIMartRequestError("APIMart returned a different task ID");

      switch (data.status) {
        case "submitted":
        case "pending":
          return { status: "pending" };
        case "processing":
          return { status: "processing" };
        case "failed":
        case "cancelled":
          return {
            status: "failed",
            errorMessage: data.error?.message ?? `APIMart task ${data.status}`,
            errorCode: data.error?.code != null ? String(data.error.code) : undefined,
          };
        case "completed": {
          const resultUrls = data.result?.videos.flatMap((video) => video.url);
          if (!resultUrls?.length) throw new APIMartRequestError("APIMart completed a task without video URLs");
          return { status: "success", resultUrls };
        }
      }
    } catch (error) {
      if (error instanceof APIMartRequestError && error.retryable) return { status: "processing" };
      throw error;
    }
  }
}
