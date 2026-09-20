import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("payment credit grants are retried safely for existing orders", () => {
  const stripe = read("app/api/stripe/webhook/webhook-handlers.ts");
  const creem = read("app/api/creem/webhook/handlers.ts");
  const credits = read("lib/payments/credit-manager.ts");

  assert.doesNotMatch(
    stripe,
    /if \(existed\) \{\s*return;\s*\}/,
    "Stripe must not skip a credit grant merely because the order already exists",
  );
  assert.doesNotMatch(
    creem,
    /if \(existed\) \{\s*return;\s*\}/,
    "Creem must not skip a credit grant merely because the order already exists",
  );
  assert.match(credits, /canGrantOrderCredits/);
});

test("order idempotency uses an atomic conflict-safe insert", () => {
  const helpers = read("lib/payments/webhook-helpers.ts");
  assert.match(helpers, /onConflictDoNothing/);
});

test("Stripe retry keeps subscription changes out of full credit grants", () => {
  const source = read("app/api/stripe/webhook/webhook-handlers.ts");
  assert.doesNotMatch(source, /if \(!existed && insertedOrder/);
  assert.match(source, /subscription && !isSubscriptionUpdateInvoice/);
});
