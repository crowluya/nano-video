import assert from "node:assert/strict";
import test from "node:test";
import { canGrantOrderCredits } from "../lib/payments/credit-grant-guard";
import { normalizePeriodStart } from "../lib/payments/period-start";

type Transaction = Parameters<typeof canGrantOrderCredits>[0];
interface OrderFixture {
  userId: string;
  planId: string;
  status: string;
}

function fixture(order: OrderFixture | null, alreadyGranted = false) {
  let locked = false;
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          for: async (mode: string) => {
            assert.equal(mode, "update");
            locked = true;
            return order ? [order] : [];
          },
          limit: async () => {
            assert.equal(
              locked,
              true,
              "must acquire order lock before checking the grant",
            );
            return alreadyGranted ? [{ id: "grant" }] : [];
          },
        }),
      }),
    }),
  } as unknown as Transaction;
  return tx;
}

for (const type of ["subscription_grant", "one_time_purchase"] as const) {
  test(`${type}: an existing paid order with no grant may be recovered`, async () => {
    assert.equal(
      await canGrantOrderCredits(
        fixture({ userId: "u", planId: "p", status: "succeeded" }),
        "o",
        "u",
        "p",
        type,
      ),
      true,
    );
  });
  test(`${type}: a repeated callback cannot replenish already spent credits`, async () => {
    assert.equal(
      await canGrantOrderCredits(
        fixture({ userId: "u", planId: "p", status: "succeeded" }, true),
        "o",
        "u",
        "p",
        type,
      ),
      false,
    );
  });
}

test("refunded and unpaid orders cannot regain credits on a delayed callback", async () => {
  for (const status of [
    "refunded",
    "partially_refunded",
    "pending",
    "failed",
  ]) {
    assert.equal(
      await canGrantOrderCredits(
        fixture({ userId: "u", planId: "p", status }),
        "o",
        "u",
        "p",
        "subscription_grant",
      ),
      false,
    );
  }
});

test("missing orders and mismatched ownership or plans fail closed", async () => {
  for (const order of [
    null,
    { userId: "other", planId: "p", status: "succeeded" },
    { userId: "u", planId: "other", status: "succeeded" },
  ]) {
    await assert.rejects(
      canGrantOrderCredits(fixture(order), "o", "u", "p", "subscription_grant"),
    );
  }
});

test("Creem period seconds and milliseconds resolve to the same allocation date", () => {
  const ms = Date.parse("2026-08-26T20:00:54Z");
  assert.equal(normalizePeriodStart(ms / 1000, ""), ms);
  assert.equal(normalizePeriodStart(ms, ""), ms);
  assert.equal(normalizePeriodStart(undefined, "2026-08-26T20:00:54Z"), ms);
  assert.throws(() => normalizePeriodStart(undefined, "invalid"));
});
