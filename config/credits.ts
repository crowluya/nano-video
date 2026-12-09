export const WELCOME_BONUS_CREDITS = 100;

export function calculateVideoCredits(
  modelId: string,
  size?: "Standard" | "High",
  duration?: "10" | "15"
): number {
  if (modelId.includes("veo")) {
    return 100;
  }

  if (!modelId.includes("pro")) {
    return duration === "15" ? 120 : 80;
  }

  const standardCost = duration === "15" ? 300 : 150;
  return size === "High" ? standardCost * 2 : standardCost;
}
