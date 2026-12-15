import type { Locale } from "@/i18n/routing";

export const editorialLocales: Locale[] = ["en", "zh"];
export const editorialPaths = [
  "/ai-commercial-generator",
  "/nano-banana-video-generator",
  "/nano-banana-image-to-video",
  "/nano-banana-text-to-video",
  "/nano-banana-video-free",
  "/nano-banana-video-prompts",
  "/nano-banana-video-pricing-limits",
  "/guides/how-to-make-videos-with-nano-banana",
  "/guides/best-nano-banana-video-prompts",
  "/guides/nano-banana-video-settings-and-limits",
];
export function isEditorialPath(path: string) {
  return editorialPaths.includes(path.replace(/\/$/, ""));
}
