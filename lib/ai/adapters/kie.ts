import type { z } from "zod";
import type { imageSchema } from "@/lib/kie/image";
import { omniInput, type videoSchema } from "@/lib/kie/omni";
import { getKieClient } from "@/lib/kie";

export type ImageInput = z.output<typeof imageSchema>;
export type VideoInput = z.output<ReturnType<typeof videoSchema>>;

function callbackUrl() {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (
    !site?.startsWith("https://") ||
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(site).hostname)
  )
    return;
  return new URL("/api/kie/callback", site).href;
}
async function upload(file: string, type: "image" | "video") {
  const [header, base64Data] = file.split(",");
  const result = await getKieClient().uploadFileBase64({
    base64Data,
    uploadPath: "generation/" + type,
    fileName: crypto.randomUUID() + "." + header.slice(11, header.indexOf(";")),
  });
  const url = result.downloadUrl || result.fileUrl;
  if (!url?.startsWith("https://")) throw new Error("Image upload failed");
  return url;
}

export async function submitImage(v: ImageInput) {
  const urls: string[] = [];
  for (const image of v.images ?? []) urls.push(await upload(image, "image"));
  return getKieClient().generateNanoBananaImage({
    model: v.modelId,
    callBackUrl: callbackUrl(),
    input: {
      prompt: v.prompt,
      resolution: v.resolution,
      aspect_ratio: v.aspectRatio,
      output_format: "png",
      ...(urls.length ? { image_input: urls } : {}),
    },
  });
}

export async function prepareVideo(v: VideoInput) {
  const client = getKieClient();
  const urls = await Promise.all(
    v.files.map((file) =>
      file.startsWith("https:") ? file : upload(file, "video"),
    ),
  );
  const input = omniInput(v.mode, urls, {
    prompt: v.prompt,
    duration: Number(v.duration ?? "8"),
    resolution: v.resolution ?? "720p",
    aspect_ratio: v.ratio,
  });
  const callBackUrl = callbackUrl();
  return () =>
    client.generateGeminiOmniVideo({ model: v.modelId, input, callBackUrl });
}
