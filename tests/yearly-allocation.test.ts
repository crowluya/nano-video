import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceYearlyDetails,
  readBalanceObject,
  readYearlyDetails,
  recoverYearlyDetails,
  yearlyAllocationDate,
} from "../lib/payments/yearly-allocation";

const start = new Date("2026-08-26T20:00:54Z");
const input = {
  start,
  monthlyCredits: 3300,
  totalMonths: 12,
  orderId: "annual-order",
};

test("restores a late initial grant without replenishing spent credits before September 26", () => {
  const details = recoverYearlyDetails({
    ...input,
    grants: [
      {
        createdAt: new Date("2026-08-28T08:44:42Z"),
        notes: "manual initial grant",
      },
    ],
  });
  assert.equal(details.remainingMonths, 11);
  assert.equal(details.nextCreditDate, "2026-09-26T00:00:00.000Z");
  assert.ok(
    new Date(details.nextCreditDate) > new Date("2026-09-20T12:00:00Z"),
  );
  assert.equal(details.lastAllocatedMonth, "2026-08");
});

test("a missing first grant starts at the paid subscription start", () => {
  const details = recoverYearlyDetails({ ...input, grants: [] });
  assert.equal(details.remainingMonths, 12);
  assert.equal(details.nextCreditDate, start.toISOString());
  assert.equal(details.lastAllocatedMonth, "");
  const next = advanceYearlyDetails(details, start);
  assert.equal(next.remainingMonths, 11);
  assert.equal(next.nextCreditDate, "2026-09-26T00:00:00.000Z");
});

test("recovers from monthly grant history instead of repeating months after metadata loss", () => {
  const details = recoverYearlyDetails({
    ...input,
    grants: [
      { createdAt: new Date("2026-08-28"), notes: "initial" },
      {
        createdAt: new Date("2026-10-26"),
        notes: "Yearly subscription monthly credits allocated",
      },
    ],
  });
  assert.equal(details.remainingMonths, 9);
  assert.equal(details.lastAllocatedMonth, "2026-10");
  assert.equal(details.nextCreditDate, "2026-11-26T00:00:00.000Z");
});

test("a delayed first grant in September still represents August", () => {
  const details = recoverYearlyDetails({
    ...input,
    grants: [
      {
        createdAt: new Date("2026-09-03"),
        notes: "Yearly plan initial credits granted",
      },
    ],
  });
  assert.equal(details.lastAllocatedMonth, "2026-08");
  assert.equal(details.remainingMonths, 11);
});

test("normalizes legacy double-encoded JSON without losing other metadata", () => {
  const details = recoverYearlyDetails({
    ...input,
    grants: [{ createdAt: start, notes: "initial" }],
  });
  const balance = readBalanceObject(
    JSON.stringify({ yearlyAllocationDetails: details, other: true }),
  );
  assert.equal(balance.other, true);
  assert.deepEqual(readYearlyDetails(balance.yearlyAllocationDetails), details);
  assert.throws(() => readBalanceObject("broken JSON"));
  assert.throws(() => readBalanceObject("[]"));
  assert.equal(readYearlyDetails({ ...details, monthlyCredits: -1 }), null);
  assert.equal(
    readYearlyDetails({ ...details, nextCreditDate: "invalid" }),
    null,
  );
});

test("month-end allocation clamps February and returns to the original day in March", () => {
  const january = new Date("2028-01-31T15:00:00Z");
  assert.equal(
    yearlyAllocationDate(january, 1).toISOString(),
    "2028-02-29T00:00:00.000Z",
  );
  assert.equal(
    yearlyAllocationDate(january, 2).toISOString(),
    "2028-03-31T00:00:00.000Z",
  );
  assert.equal(
    yearlyAllocationDate(new Date("2027-01-31"), 1).toISOString(),
    "2027-02-28T00:00:00.000Z",
  );
});

test("stops after all twelve installments, including a year boundary", () => {
  let details = recoverYearlyDetails({ ...input, grants: [] });
  for (let month = 0; month < 12; month++)
    details = advanceYearlyDetails(details, start);
  assert.equal(details.remainingMonths, 0);
  assert.equal(details.lastAllocatedMonth, "2027-07");
  assert.equal(details.nextCreditDate, "2027-08-26T00:00:00.000Z");
});

test("rejects invalid plan values rather than inventing credit amounts", () => {
  assert.throws(() =>
    recoverYearlyDetails({ ...input, monthlyCredits: 0, grants: [] }),
  );
  assert.throws(() =>
    recoverYearlyDetails({ ...input, totalMonths: 99, grants: [] }),
  );
});
