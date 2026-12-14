import type Stripe from "stripe";
export function stripeId(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (
    value &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string"
  )
    return value.id || null;
  return null;
}
export function stripePeriod(subscription: Stripe.Subscription) {
  const item = subscription.items.data[0];
  const legacy = subscription as Stripe.Subscription & {
    current_period_start?: number;
    current_period_end?: number;
  };
  const start = item?.current_period_start ?? legacy.current_period_start;
  const end = item?.current_period_end ?? legacy.current_period_end;
  return {
    start: start ? new Date(start * 1000) : null,
    end: end ? new Date(end * 1000) : null,
  };
}
export function paymentIntent(invoice: Stripe.Invoice) {
  const payments = invoice.payments?.data;
  return (
    stripeId(
      (payments?.find((p) => p.status === "paid") ?? payments?.[0])?.payment
        ?.payment_intent,
    ) ?? stripeId("payment_intent" in invoice && invoice.payment_intent)
  );
}
