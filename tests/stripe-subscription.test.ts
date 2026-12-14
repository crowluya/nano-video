import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { readBalanceObject } from "../lib/payments/yearly-allocation";
import { paymentIntent, stripePeriod } from "../lib/payments/stripe-fields";

test("bounded JSON decoding and Stripe invoice formats", () => {
  const data = { yearlyAllocationDetails: { remainingMonths: 3 } };
  const encoded = JSON.stringify(JSON.stringify(data));
  assert.deepEqual(readBalanceObject(encoded), data);
  assert.throws(() => readBalanceObject(JSON.stringify(encoded)));
  assert.equal(
    paymentIntent({
      payments: { data: [{ payment: { payment_intent: { id: "pi" } } }] },
    } as Stripe.Invoice),
    "pi",
  );
  assert.equal(
    stripePeriod({
      items: { data: [{ current_period_start: 123 }] },
    } as Stripe.Subscription).start?.getTime(),
    123000,
  );
});
test(
  "Stripe lifecycle",
  { skip: !process.env.VIDEO_TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.VIDEO_TEST_DATABASE_URL!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
        /^\/(test_|omni_)/.test(url.pathname),
    );
    process.env.DATABASE_URL = url.href;
    const id = randomUUID(),
      customer = randomUUID(),
      price = randomUUID(),
      active = randomUUID(),
      old = randomUUID();
    const start = Math.floor(Date.now() / 1000) - 3600;
    const sub = (key: string) => ({
      id: key,
      customer,
      status: key === old ? "canceled" : "active",
      metadata: {},
      items: { data: [{ price: { id: price, product: "prod" } }] },
      current_period_start: start,
      current_period_end: start + 365 * 86400,
      cancel_at_period_end: false,
    });
    function mock(path: string, exports: object) {
      require.cache[require.resolve(path)] = {
        loaded: true,
        exports,
      } as NodeModule;
    }
    const webhooks = new Stripe("sk_test_local").webhooks;
    const secret = randomUUID();
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const headers = new Headers();
    mock("next/headers", { headers: async () => headers });
    mock("../lib/stripe", {
      stripe: {
        webhooks,
        subscriptions: { retrieve: async (key: string) => sub(key) },
      },
    });
    mock("../lib/auth/server", {});
    mock("../actions/resend", {});
    const { db } = await import("../lib/db");
    const { user, usage, subscriptions, orders, pricingPlans, creditLogs } =
      await import("../lib/db/schema");
    const { handleSubscriptionUpdate, handleInvoicePaid } = await import(
      "../app/api/stripe/webhook/webhook-handlers"
    );
    const { recoverYearlySubscriptionCredits } = await import(
      "../lib/payments/yearly-credit-recovery"
    );
    const [plan] = await db
      .insert(pricingPlans)
      .values({
        environment: "test",
        cardTitle: "Annual",
        stripePriceId: price,
        recurringInterval: "year",
        benefitsJsonb: { monthlyCredits: 1900, totalMonths: 12 },
      })
      .returning();
    const balance = async () =>
      (await db.select().from(usage).where(eq(usage.userId, id)))[0];
    const logs = () =>
      db.select().from(creditLogs).where(eq(creditLogs.userId, id));
    try {
      await db.insert(user).values({
        id,
        email: id + "@example.invalid",
        stripeCustomerId: customer,
      });
      await handleSubscriptionUpdate(
        sub(old) as unknown as Stripe.Subscription,
        true,
      );
      await t.test(
        "signed subscription checkout reaches sync before invoice",
        async () => {
          const { POST } = await import("../app/api/stripe/webhook/route");
          const payload = JSON.stringify({
            type: "checkout.session.completed",
            data: {
              object: { mode: "subscription", customer, subscription: active },
            },
          });
          headers.set(
            "stripe-signature",
            webhooks.generateTestHeaderString({ payload, secret }),
          );
          const res = await POST(
            new Request("https://local.invalid/api/stripe/webhook", {
              method: "POST",
              body: payload,
              headers,
            }),
          );
          assert.equal(res.status, 200);
          assert.equal((await logs()).length, 0);
        },
      );
      assert.equal(
        (
          await db
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.subscriptionId, active))
        )[0].userId,
        id,
      );
      await t.test(
        "missing metadata, concurrent duplicate invoices grant once",
        async () => {
          const inv = {
            id: randomUUID(),
            status: "paid",
            billing_reason: "subscription_create",
            amount_paid: 19900,
            subtotal: 19900,
            currency: "usd",
            customer,
            payment_intent: "pi_" + id,
          };
          await Promise.all([
            handleInvoicePaid({
              ...inv,
              subscription: active,
            } as unknown as Stripe.Invoice),
            handleInvoicePaid({
              ...inv,
              parent: {
                subscription_details: { subscription: { id: active } },
              },
            } as unknown as Stripe.Invoice),
          ]);
          const rows = await db
            .select()
            .from(orders)
            .where(eq(orders.userId, id));
          assert.equal(rows.length, 1);
          assert.equal(rows[0].stripePaymentIntentId, inv.payment_intent);
          assert.equal(rows[0].planId, plan.id);
          assert.equal((await balance()).subscriptionCreditsBalance, 1900);
          assert.equal((await logs()).length, 1);
        },
      );
      await t.test(
        "old cancellation preserves replacement balance and annual schedule",
        async () => {
          const before = await balance();
          assert.ok(
            readBalanceObject(before.balanceJsonb).yearlyAllocationDetails,
          );
          for (const status of ["trialing", "scheduled_cancel", "active"]) {
            await db
              .update(subscriptions)
              .set({ status })
              .where(eq(subscriptions.subscriptionId, active));
            await handleSubscriptionUpdate(
              sub(old) as unknown as Stripe.Subscription,
              true,
            );
            assert.deepEqual(await balance(), before);
          }
        },
      );
      await t.test(
        "double serialized annual cursor recovers and persists object",
        async () => {
          const before = await balance();
          await db
            .update(usage)
            .set({
              balanceJsonb: JSON.stringify(JSON.stringify(before.balanceJsonb)),
              subscriptionCreditsBalance: 0,
            })
            .where(eq(usage.userId, id));
          await recoverYearlySubscriptionCredits(
            id,
            new Date((start + 35 * 86400) * 1000),
          );
          const after = await balance();
          assert.equal(typeof after.balanceJsonb, "object");
          assert.equal(after.subscriptionCreditsBalance, 1900);
          assert.equal((await logs()).length, 2);
        },
      );
      await t.test(
        "last cancellation clears only subscription balance",
        async () => {
          await db
            .delete(subscriptions)
            .where(eq(subscriptions.subscriptionId, active));
          await handleSubscriptionUpdate(
            sub(old) as unknown as Stripe.Subscription,
            true,
          );
          const after = await balance();
          assert.equal(after.subscriptionCreditsBalance, 0);
          assert.deepEqual(after.balanceJsonb, {});
          assert.equal(
            (await logs()).filter((l) => l.type === "subscription_ended_revoke")
              .length,
            1,
          );
        },
      );
    } finally {
      await db.delete(user).where(eq(user.id, id));
      await db.delete(pricingPlans).where(eq(pricingPlans.id, plan.id));
      await db.$client.end();
    }
  },
);
