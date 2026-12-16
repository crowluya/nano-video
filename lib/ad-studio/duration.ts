import { z } from "zod";
import { calculateVideoCredits } from "@/config/credits";
import { GEMINI_OMNI_MODEL_ID, OMNI_FRAME_MAX_SECONDS } from "@/config/models";

export const target = z.number().int().min(6).max(120);
export const ending = z.number().int().min(0).max(4);
export type Resolution = "360p" | "720p" | "1080p";
export function estimateAdCredits(seconds: number[], resolution: Resolution) {
  return seconds.reduce(
    (n, d) =>
      n + calculateVideoCredits(GEMINI_OMNI_MODEL_ID, resolution, String(d)),
    0,
  );
}

// Keep the model's proposed pacing where feasible. For invalid plans, find
// the least expensive legal allocation, then prefer even, balanced shots.
export function splitDuration(
  total: number,
  end = 0,
  frames = false,
  resolution: Resolution = "720p",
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
  const cost = Array.from({ length: max + 1 }, (_, d) =>
    d < 3 ? 0 : estimateAdCredits([d], resolution),
  );
  for (let i = 0; i < count; i++) {
    const prior = Array.from(best);
    best.clear();
    for (const [t, entry] of prior)
      for (let d = 3; d <= max && d + t <= length; d++) {
        const score =
          entry.score +
          cost[d] * 1e6 +
          (d % 2) * 10000 +
          (d - length / count) ** 2;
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

// Keep the first 360p test within the welcome balance. Five seconds cannot
// be split into two legal shots, so show the full cost for that case.
export function trialPacing(parts: number[], resolution: Resolution) {
  if (resolution !== "360p" || parts[0] <= 4) return parts;
  const total = parts.reduce((sum, n) => sum + n, 0);
  if (total === 5) return parts;
  const first = total === 6 ? 3 : 4;
  const tail = total - first;
  if (tail < 6) return [first, tail];
  return [first, ...splitDuration(tail, 0, false, resolution, parts.slice(1))];
}
