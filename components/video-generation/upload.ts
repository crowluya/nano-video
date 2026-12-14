import { trackFunnel } from "@/lib/analytics/funnel";
import { isValidVideoImage, VIDEO_IMAGE_TYPES } from "@/config/video-images";
import { toast } from "sonner";

export const videoImageAccept = VIDEO_IMAGE_TYPES.join(",");

export function validateImageSelection(file: File) {
  if (isValidVideoImage(file)) return true;
  toast.error("Choose a non-empty PNG, JPEG or WebP image up to 10 MB.");
  return false;
}

export async function uploadImage(blob: Blob) {
  const response = await fetch("/api/generation/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: blob.type, size: blob.size }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Upload failed");
  if (result.data.inline) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const put = await fetch(result.data.presignedUrl, {
    method: "PUT",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!put.ok) throw new Error("Image upload failed");
  trackFunnel("image_uploaded");
  return String(result.data.publicObjectUrl);
}

export function videoBody(data: Record<string, unknown>) {
  const body = JSON.stringify(data);
  if (new Blob([body]).size > 3 * 1024 * 1024)
    throw new Error(
      "Images exceed the 3 MB inline request limit. Use smaller images or configure R2.",
    );
  return body;
}

// Only the browser reads the provider URL. The server signs a new user-scoped
// upload and never fetches a caller-supplied host.
export async function uploadGeneratedStill(source: string) {
  if (!source.startsWith("https://") && !source.startsWith("data:image/"))
    throw new Error("Invalid image source");
  const response = await fetch(source, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Image unavailable");
  const blob = await response.blob();
  if (!isValidVideoImage(blob)) throw new Error("Unsupported image");
  return uploadImage(blob);
}
