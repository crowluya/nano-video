export const VIDEO_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const MAX_VIDEO_IMAGE_BYTES = 10 * 1024 * 1024;

export function isValidVideoImage({ type, size }: Pick<Blob, "type" | "size">) {
  return (
    VIDEO_IMAGE_TYPES.some((mime) => mime === type) &&
    size > 0 &&
    size <= MAX_VIDEO_IMAGE_BYTES
  );
}
