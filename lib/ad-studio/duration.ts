import { z } from "zod";
import { OMNI_FRAME_MAX_SECONDS } from "@/config/models";

export const target = z.number().int().min(6).max(120);
export const ending = z.number().int().min(0).max(4);
export const studioRates = { "360p": 8, "720p": 15, "1080p": 22 } as const;
export type Resolution = keyof typeof studioRates;
export function estimateAdCredits(seconds: number[], resolution: Resolution) {
  const rate = studioRates[resolution];
  if (!rate || seconds.some((d) => !Number.isInteger(d) || d < 3 || d > 15))
    throw new Error("Invalid Studio video configuration");
  return seconds.reduce((sum, d) => sum + d, 0) * rate;
}

// Keep valid model pacing. Otherwise prefer even, balanced shots.
export function splitDuration(
  total: number,
  end = 0,
  frames = false,
  proposed: number[] = [],
) {
  const length = target.parse(total) - ending.parse(end);
  if (length < 3)
    throw new RangeError("Leave at least three seconds for footage");
  const max = frames ? OMNI_FRAME_MAX_SECONDS : 15;
  if (
    proposed.length &&
    proposed.every((d) => Number.isInteger(d) && d >= 3 && d <= max) &&
    proposed.reduce((a, b) => a + b, 0) === length
  )
    return proposed;
  const count =
    proposed.length * 3 <= length && proposed.length * max >= length
      ? proposed.length
      : Math.ceil(length / Math.min(max, 9));
  const best = new Map<number, { score: number; path: number[] }>();
  best.set(0, { score: 0, path: [] });
  for (let i = 0; i < count; i++) {
    const prior = Array.from(best);
    best.clear();
    for (const [t, entry] of prior)
      for (let d = 3; d <= max && d + t <= length; d++) {
        const score = entry.score + (d % 2) * 10000 + (d - length / count) ** 2;
        if (score < (best.get(t + d)?.score ?? Infinity))
          best.set(t + d, { score, path: [...entry.path, d] });
      }
  }
  return best.get(length)!.path;
}

export function beats(seconds: number) {
  const parts = seconds > 8 ? Math.ceil(seconds / 5) : 1;
  return Array.from(
    { length: parts },
    (_, i) =>
      Math.round((seconds * i) / parts) +
      "–" +
      Math.round((seconds * (i + 1)) / parts) +
      "s",
  );
}

// Four or five seconds of footage cannot be split into two legal shots.
export function trialPacing(parts: number[], resolution: Resolution) {
  if (resolution !== "360p" || parts[0] === 3) return parts;
  const total = parts.reduce((sum, n) => sum + n, 0);
  if (total < 6) return parts;
  const tail = total - 3;
  if (tail < 6) return [3, tail];
  return [3, ...splitDuration(tail, 0, false, parts.slice(1))];
}
