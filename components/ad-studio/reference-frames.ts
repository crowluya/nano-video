"use client";

function waitForMedia(
  video: HTMLVideoElement,
  event: string,
  signal: AbortSignal,
  start: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = window.setTimeout(failed, 8_000);
    function cleanup() {
      window.clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", failed);
    }
    function ready() {
      cleanup();
      resolve();
    }
    function failed() {
      cleanup();
      reject(new Error("Source frame is unavailable"));
    }
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", failed, { once: true });
    try {
      start();
    } catch {
      failed();
    }
  });
}

// Adapted from Fruit Drama's frame reader. No server fetch of arbitrary URLs.
// Upload only ordered stills, keeping the product identity inputs separate.
export async function sampleReference(source: File | string) {
  const file = typeof source !== "string";
  if (file ? source.size > 100 * 1024 * 1024 : !/^https:\/\//i.test(source))
    throw new Error("Invalid reference");
  const url = file ? URL.createObjectURL(source) : source;
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  const signal = AbortSignal.timeout(30000);
  try {
    await waitForMedia(video, "loadeddata", signal, () => {
      video.src = url;
    });
    const duration = video.duration;
    if (
      !Number.isFinite(duration) ||
      duration < 1 ||
      duration > 600 ||
      !video.videoWidth
    )
      throw new Error("Invalid length");
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      640 / Math.max(video.videoHeight, video.videoWidth),
    );
    canvas.width = Math.max(1, Math.round(scale * video.videoWidth));
    canvas.height = Math.max(1, Math.round(scale * video.videoHeight));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    const result = [];
    for (const fraction of [0, 0.04, 0.15, 0.3, 0.5, 0.7, 0.87, 0.97]) {
      const at = Math.round(duration * fraction * 1000) / 1000;
      if (at)
        await waitForMedia(video, "seeked", signal, () => {
          video.currentTime = at;
        });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error("Cannot read frame")),
          "image/jpeg",
          0.82,
        ),
      );
      result.push({ frame, at });
    }
    return result;
  } finally {
    video.removeAttribute("src");
    video.load();
    if (file) URL.revokeObjectURL(url);
  }
}
