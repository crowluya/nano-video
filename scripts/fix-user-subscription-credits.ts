import * as dotenv from 'dotenv';
import { resolve } from 'path';
import postgres from 'postgres';
import Stripe from 'stripe';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });

const TARGET_USER_ID = 'ace5982e-7088-495c-ab48-79c73507c3a4';
const TARGET_SUBSCRIPTION_ID = 'sub_1TFDAxPkgO0K5Ppvsv15saSb';

async function fixUserSubscriptionCredits() {
  const connectionString = process.env.DATABASE_URL;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;

  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set');
  }
  if (!stripeSecretKey) {
    throw new Error('STRIPE_SECRET_KEY environment variable is not set');
  }

  const stripe = new Stripe(stripeSecretKey, {
    typescript: true,
  });

  console.log('Connecting to database...');
  const client = postgres(connectionString);

  try {
    // 1. Get subscription from Stripe
    console.log('\n📥 Fetching subscription from Stripe...');
    const subscription = await stripe.subscriptions.retrieve(TARGET_SUBSCRIPTION_ID);

    console.log(`  Subscription ID: ${subscription.id}`);
    console.log(`  Status: ${subscription.status}`);
    console.log(`  Customer: ${subscription.customer}`);
    const periodStart = (subscription as any).current_period_start || subscription.items.data[0]?.current_period_start;
    const periodEnd = (subscription as any).current_period_end || subscription.items.data[0]?.current_period_end;
    console.log(`  Current Period Start: ${new Date(periodStart * 1000)}`);
    console.log(`  Current Period End: ${new Date(periodEnd * 1000)}`);

    // Get price and plan info
    const priceId = subscription.items.data[0]?.price?.id;
    const productId = typeof subscription.items.data[0]?.price?.product === 'string'
      ? subscription.items.data[0]?.price?.product
      : subscription.items.data[0]?.price?.product?.id;

    console.log(`  Price ID: ${priceId}`);
    console.log(`  Product ID: ${productId}`);

    // 2. Get plan from database
    console.log('\n📦 Finding plan in database...');
    const plans = await client`
      SELECT id, name, recurring_interval, benefits_jsonb, stripe_price_id
      FROM pricing_plans
      WHERE id = 'b124525d-bac1-4f33-8e0e-d52bf588245c'
         OR stripe_price_id = ${priceId}
    `;

    if (plans.length === 0) {
      console.error('  ⚠️  Plan not found in database!');
      return;
    }

    const plan = plans[0];
    console.log(`  Plan ID: ${plan.id}`);
    console.log(`  Plan Name: ${plan.name}`);
    console.log(`  Recurring Interval: ${plan.recurring_interval}`);
    console.log(`  Benefits: ${JSON.stringify(plan.benefits_jsonb)}`);

    // 3. Check if order already exists
    console.log('\n🔍 Checking for existing order...');
    const existingOrders = await client`
      SELECT id FROM orders
      WHERE user_id = ${TARGET_USER_ID}
        AND subscription_id = ${TARGET_SUBSCRIPTION_ID}
    `;

    if (existingOrders.length > 0) {
      console.log('  ⚠️  Order already exists for this subscription!');
      console.log(`  Order ID: ${existingOrders[0].id}`);

      // Check if credits were granted
      const creditLogs = await client`
        SELECT id, amount, type FROM credit_logs
        WHERE user_id = ${TARGET_USER_ID}
          AND related_order_id = ${existingOrders[0].id}
      `;

      if (creditLogs.length > 0) {
        console.log('  Credits already granted for this order.');
        console.log(`  Credit Log: ${JSON.stringify(creditLogs)}`);
        return;
      }
    }

    // 4. Get invoices from Stripe to find the initial payment
    console.log('\n📄 Fetching invoices from Stripe...');
    const invoices = await stripe.invoices.list({
      subscription: TARGET_SUBSCRIPTION_ID,
      limit: 5,
    });

    let initialInvoice: Stripe.Invoice | null = null;
    for (const inv of invoices.data) {
      console.log(`  Invoice: ${inv.id}, Status: ${inv.status}, Reason: ${inv.billing_reason}, Amount: ${inv.amount_paid}`);
      if (inv.billing_reason === 'subscription_create' && inv.status === 'paid') {
        initialInvoice = inv;
      }
    }

    if (!initialInvoice && invoices.data.length > 0) {
      // Use the first paid invoice
      initialInvoice = invoices.data.find(inv => inv.status === 'paid') || null;
    }

    // 5. Create order
    console.log('\n📝 Creating order...');
    const orderId = crypto.randomUUID();
    const invoiceId = initialInvoice?.id || `sub_${TARGET_SUBSCRIPTION_ID}_initial`;

    const benefits = plan.benefits_jsonb as any;
    const monthlyCredits = benefits?.monthlyCredits || 0;
    const totalMonths = benefits?.totalMonths || 12;
    const totalCredits = monthlyCredits * totalMonths;

    await client`
      INSERT INTO orders (
        id, user_id, provider, provider_order_id, order_type, status,
        subscription_id, plan_id, price_id, product_id,
        amount_total, currency, metadata, created_at, updated_at
      )
      VALUES (
        ${orderId},
        ${TARGET_USER_ID},
        'stripe',
        ${invoiceId},
        'subscription_initial',
        'succeeded',
        ${TARGET_SUBSCRIPTION_ID},
        ${plan.id},
        ${priceId},
        ${productId},
        ${initialInvoice?.amount_paid?.toString() || '0'},
        ${initialInvoice?.currency || 'usd'},
        ${JSON.stringify({
      stripeSubscriptionId: TARGET_SUBSCRIPTION_ID,
      stripeCustomerId: subscription.customer,
      billingReason: initialInvoice?.billing_reason || 'manual_fix',
      fixReason: 'Manual fix for missing webhook',
    })},
        NOW(),
        NOW()
      )
    `;
    console.log(`  ✅ Order created: ${orderId}`);

    // 6. Grant credits
    console.log('\n💰 Granting subscription credits...');
    const currentPeriodStart = periodStart * 1000;
    const startDate = new Date(currentPeriodStart);
    const nextCreditDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, startDate.getDate());

    const yearlyDetails = {
      yearlyAllocationDetails: {
        remainingMonths: totalMonths - 1,
        nextCreditDate: nextCreditDate.toISOString(),
        monthlyCredits: monthlyCredits,
        lastAllocatedMonth: `${startDate.getFullYear()}-${(startDate.getMonth() + 1).toString().padStart(2, '0')}`,
        relatedOrderId: orderId,
      }
    };

    // Update usage table
    await client`
      INSERT INTO usage (user_id, subscription_credits_balance, one_time_credits_balance, balance_jsonb, created_at, updated_at)
      VALUES (${TARGET_USER_ID}, ${monthlyCredits}, 0, ${JSON.stringify(yearlyDetails)}, NOW(), NOW())
      ON CONFLICT (user_id)
      DO UPDATE SET
        subscription_credits_balance = ${monthlyCredits},
        balance_jsonb = ${JSON.stringify(yearlyDetails)},
        updated_at = NOW()
    `;
    console.log(`  ✅ Usage updated: subscriptionCreditsBalance = ${monthlyCredits}`);

    // Insert credit log
    await client`
      INSERT INTO credit_logs (
        id, user_id, amount, one_time_balance_after, subscription_balance_after,
        type, notes, related_order_id, created_at
      )
      VALUES (
        ${crypto.randomUUID()},
        ${TARGET_USER_ID},
        ${monthlyCredits},
        0,
        ${monthlyCredits},
        'subscription_grant',
        'Yearly plan initial credits granted (manual fix)',
        ${orderId},
        NOW()
      )
    `;
    console.log(`  ✅ Credit log created: +${monthlyCredits} credits`);

    // 7. Verify the fix
    console.log('\n✅ Verifying the fix...');
    const usage = await client`
      SELECT subscription_credits_balance, one_time_credits_balance, balance_jsonb
      FROM usage WHERE user_id = ${TARGET_USER_ID}
    `;
    console.log(`  Subscription Credits: ${usage[0]?.subscription_credits_balance}`);
    console.log(`  One-Time Credits: ${usage[0]?.one_time_credits_balance}`);

    const orders = await client`
      SELECT id, order_type, status, created_at FROM orders
      WHERE user_id = ${TARGET_USER_ID}
      ORDER BY created_at DESC
    `;
    console.log(`  Orders count: ${orders.length}`);
    orders.forEach((o, i) => {
      console.log(`    ${i + 1}. ${o.id} - ${o.order_type} - ${o.status}`);
    });

    console.log('\n🎉 Fix complete!');
    console.log(`\n📊 Summary:`);
    console.log(`  User: ${TARGET_USER_ID}`);
    console.log(`  Subscription: ${TARGET_SUBSCRIPTION_ID}`);
    console.log(`  Order ID: ${orderId}`);
    console.log(`  Credits Granted: ${monthlyCredits} (monthly allocation)`);
    console.log(`  Total Annual Credits: ${totalCredits} (over ${totalMonths} months)`);

  } catch (error) {
    console.error('❌ Error:', error);
    throw error;
  } finally {
    await client.end();
  }
}

fixUserSubscriptionCredits()
  .then(() => {
    console.log('\n✨ Done!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
