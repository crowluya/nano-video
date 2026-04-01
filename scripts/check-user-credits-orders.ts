import * as dotenv from 'dotenv';
import { resolve } from 'path';
import postgres from 'postgres';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });

const TARGET_EMAIL = 'christopheparis.diffusion@gmail.com';
const TARGET_USER_ID = 'ace5982e-7088-495c-ab48-79c73507c3a4';

async function checkUserCreditsOrders() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set');
  }

  console.log('Connecting to database...');
  const client = postgres(connectionString);

  try {
    // 1. Verify user by email or id
    console.log('\n👤 User Info:');
    const users = await client`
      SELECT id, email, name, role, created_at
      FROM "user"
      WHERE email = ${TARGET_EMAIL} OR id = ${TARGET_USER_ID}
    `;

    if (users.length === 0) {
      console.log('  ⚠️  No user found with this email or id');
      return;
    }

    const user = users[0];
    console.log(`  ID: ${user.id}`);
    console.log(`  Email: ${user.email}`);
    console.log(`  Name: ${user.name || 'N/A'}`);
    console.log(`  Role: ${user.role}`);
    console.log(`  Created: ${user.created_at}`);

    const userId = user.id;

    // 2. Check current credit balance (usage table)
    console.log(`\n💳 Current Credit Balance:`);
    const usage = await client`
      SELECT 
        one_time_credits_balance,
        subscription_credits_balance,
        balance_jsonb,
        created_at,
        updated_at
      FROM usage
      WHERE user_id = ${userId}
    `;

    if (usage.length === 0) {
      console.log('  ⚠️  No usage record found');
    } else {
      const u = usage[0];
      const total = u.one_time_credits_balance + u.subscription_credits_balance;
      console.log(`  One-Time Credits: ${u.one_time_credits_balance}`);
      console.log(`  Subscription Credits: ${u.subscription_credits_balance}`);
      console.log(`  Total Credits: ${total}`);
      console.log(`  Balance JSONB: ${JSON.stringify(u.balance_jsonb)}`);
      console.log(`  Updated: ${u.updated_at}`);
    }

    // 3. Check credit logs (recent 20)
    console.log(`\n💰 Credit Logs (Recent 20):`);
    const logs = await client`
      SELECT 
        id,
        amount,
        type,
        notes,
        one_time_balance_after,
        subscription_balance_after,
        related_order_id,
        created_at
      FROM credit_logs
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT 20
    `;

    if (logs.length === 0) {
      console.log('  ⚠️  No credit logs found');
    } else {
      logs.forEach((log, index) => {
        const sign = log.amount >= 0 ? '+' : '';
        console.log(`\n  ${index + 1}. [${log.created_at}] ${sign}${log.amount} (${log.type})`);
        console.log(`     Notes: ${log.notes || 'N/A'}`);
        console.log(`     Balance After: OneTime=${log.one_time_balance_after}, Sub=${log.subscription_balance_after}`);
        console.log(`     Related Order: ${log.related_order_id || 'N/A'}`);
      });
    }

    // 4. Check subscriptions
    console.log(`\n📅 Subscriptions:`);
    const subscriptions = await client`
      SELECT 
        id,
        provider,
        subscription_id,
        customer_id,
        plan_id,
        status,
        current_period_start,
        current_period_end,
        cancel_at_period_end,
        created_at
      FROM subscriptions
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
    `;

    if (subscriptions.length === 0) {
      console.log('  ⚠️  No subscriptions found');
    } else {
      subscriptions.forEach((sub, index) => {
        console.log(`\n  ${index + 1}. [${sub.created_at}] ${sub.status}`);
        console.log(`     Subscription ID: ${sub.id}`);
        console.log(`     Provider: ${sub.provider}`);
        console.log(`     Stripe Subscription: ${sub.subscription_id}`);
        console.log(`     Customer ID: ${sub.customer_id}`);
        console.log(`     Plan ID: ${sub.plan_id}`);
        console.log(`     Period: ${sub.current_period_start} ~ ${sub.current_period_end}`);
        console.log(`     Cancel at period end: ${sub.cancel_at_period_end}`);
      });
    }

    // 5. Check orders (recent 20)
    console.log(`\n📦 Orders (Recent 20):`);
    const orders = await client`
      SELECT 
        id,
        provider,
        provider_order_id,
        order_type,
        status,
        amount_total,
        currency,
        plan_id,
        stripe_payment_intent_id,
        stripe_invoice_id,
        subscription_id,
        created_at
      FROM orders
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT 20
    `;

    if (orders.length === 0) {
      console.log('  ⚠️  No orders found');
    } else {
      orders.forEach((order, index) => {
        console.log(`\n  ${index + 1}. [${order.created_at}] ${order.status}`);
        console.log(`     Order ID: ${order.id}`);
        console.log(`     Provider: ${order.provider} / ${order.provider_order_id}`);
        console.log(`     Type: ${order.order_type}`);
        console.log(`     Amount: ${order.amount_total} ${order.currency}`);
        console.log(`     Plan ID: ${order.plan_id || 'N/A'}`);
        if (order.stripe_payment_intent_id) {
          console.log(`     Stripe PaymentIntent: ${order.stripe_payment_intent_id}`);
        }
        if (order.stripe_invoice_id) {
          console.log(`     Stripe Invoice: ${order.stripe_invoice_id}`);
        }
        if (order.subscription_id) {
          console.log(`     Subscription ID: ${order.subscription_id}`);
        }
      });
    }

    // 5. Summary
    console.log(`\n📊 Summary:`);
    console.log(`  User: ${user.email} (${userId})`);
    if (usage.length > 0) {
      const u = usage[0];
      console.log(`  Total Credits: ${u.one_time_credits_balance + u.subscription_credits_balance}`);
    }
    console.log(`  Total Orders: ${orders.length}`);
    console.log(`  Total Credit Logs: ${logs.length}`);

    console.log('\n✅ Check complete!');
  } catch (error) {
    console.error('❌ Error:', error);
    throw error;
  } finally {
    await client.end();
  }
}

checkUserCreditsOrders()
  .then(() => {
    console.log('\n✨ Done!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
