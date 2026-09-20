/** Providers may send Unix seconds, milliseconds, or an ISO fallback date. */
export function normalizePeriodStart(
  value: number | undefined,
  fallback: string,
): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 10_000_000_000 ? value * 1000 : value;
  }
  const timestamp = Date.parse(fallback);
  if (!Number.isFinite(timestamp))
    throw new Error("Invalid subscription period start");
  return timestamp;
}
