export interface YearlyAllocationDetails {
  remainingMonths: number;
  nextCreditDate: string;
  monthlyCredits: number;
  lastAllocatedMonth: string;
  relatedOrderId: string;
}

export interface YearlyGrant {
  createdAt: Date;
  notes: string | null;
}

export function readBalanceObject(value: unknown): Record<string, unknown> {
  // Older maintenance scripts stored a JSON string inside the JSONB column.
  let parsed = value;
  for (let depth = 0; depth < 2 && typeof parsed === "string"; depth++) {
    parsed = JSON.parse(parsed);
  }
  if (parsed === null || parsed === undefined) return {};
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid credit allocation metadata");
  }
  return parsed as Record<string, unknown>;
}

export function readYearlyDetails(
  value: unknown,
): YearlyAllocationDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (
    !Number.isInteger(data.remainingMonths) ||
    Number(data.remainingMonths) < 0 ||
    Number(data.remainingMonths) > 12 ||
    !Number.isInteger(data.monthlyCredits) ||
    Number(data.monthlyCredits) <= 0 ||
    typeof data.nextCreditDate !== "string" ||
    !Number.isFinite(Date.parse(data.nextCreditDate)) ||
    typeof data.lastAllocatedMonth !== "string" ||
    !/^\d{4}-\d{2}$/.test(data.lastAllocatedMonth) ||
    typeof data.relatedOrderId !== "string"
  )
    return null;
  return data as unknown as YearlyAllocationDetails;
}

// Anchor every month to the subscription day, clamping month ends without drift.
export function yearlyAllocationDate(start: Date, month: number): Date {
  if (month === 0) return new Date(start);
  const date = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + month, 1),
  );
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return date;
}

interface RecoveryInput {
  start: Date;
  monthlyCredits: number;
  totalMonths: number;
  orderId: string;
  grants: YearlyGrant[];
}

export function recoverYearlyDetails(
  input: RecoveryInput,
): YearlyAllocationDetails {
  const { start, monthlyCredits, totalMonths, orderId, grants } = input;
  if (
    !Number.isInteger(monthlyCredits) ||
    monthlyCredits <= 0 ||
    !Number.isInteger(totalMonths) ||
    totalMonths < 1 ||
    totalMonths > 12 ||
    !Number.isFinite(start.getTime())
  ) {
    throw new Error("Invalid yearly plan benefits");
  }
  // An initial grant may have been posted late; its posting date is not a new month.
  let allocated = grants.length > 0 ? 1 : 0;
  for (let month = 1; month < totalMonths; month++) {
    const key = yearlyAllocationDate(start, month).toISOString().slice(0, 7);
    if (
      grants.some(
        (grant) =>
          grant.notes === "Yearly subscription monthly credits allocated" &&
          grant.createdAt.toISOString().slice(0, 7) === key,
      )
    )
      allocated = Math.max(allocated, month + 1);
  }
  return {
    remainingMonths: totalMonths - allocated,
    nextCreditDate: yearlyAllocationDate(start, allocated).toISOString(),
    monthlyCredits,
    lastAllocatedMonth:
      allocated > 0
        ? yearlyAllocationDate(start, allocated - 1)
            .toISOString()
            .slice(0, 7)
        : "",
    relatedOrderId: orderId,
  };
}

export function advanceYearlyDetails(
  details: YearlyAllocationDetails,
  start: Date,
): YearlyAllocationDetails {
  const allocated = new Date(details.nextCreditDate);
  const month =
    (allocated.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    allocated.getUTCMonth() -
    start.getUTCMonth();
  return {
    ...details,
    remainingMonths: details.remainingMonths - 1,
    nextCreditDate: yearlyAllocationDate(start, month + 1).toISOString(),
    lastAllocatedMonth: allocated.toISOString().slice(0, 7),
  };
}
