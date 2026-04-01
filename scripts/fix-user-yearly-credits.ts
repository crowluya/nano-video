import * as dotenv from 'dotenv';
import { resolve } from 'path';
import postgres from 'postgres';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });

const TARGET_USER_ID = 'ace5982e-7088-495c-ab48-79c73507c3a4';
const TARGET_PLAN_ID = 'b124525d-bac1-4f33-8e0e-d52bf588245c';

async function fixUserYearlyCredits() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set');
  }

  console.log('Connecting to database...');
  const client = postgres(connectionString);

  try {
    // 1. Get plan benefits
    console.log('\n📦 Fetching plan benefits...');
    const plans = await client`
      SELECT id, card_title, recurring_interval, benefits_jsonb
      FROM pricing_plans
      WHERE id = ${TARGET_PLAN_ID}
    `;

    if (plans.length === 0) {
      console.error('  ⚠️  Plan not found!');
      return;
    }

    const plan = plans[0];
    const benefits = plan.benefits_jsonb as any;
    const monthlyCredits = benefits?.monthlyCredits || 0;
    const totalMonths = benefits?.totalMonths || 12;

    console.log(`  Plan: ${plan.card_title}`);
    console.log(`  Interval: ${plan.recurring_interval}`);
    console.log(`  Monthly Credits: ${monthlyCredits}`);
    console.log(`  Total Months: ${totalMonths}`);
    console.log(`  Total Annual Credits: ${monthlyCredits * totalMonths}`);

    // 2. Create order
    console.log('\n📝 Creating order...');
    const orderId = crypto.randomUUID();
    const now = new Date();
    const periodStart = now;
    const nextCreditDate = new Date(now.getFullYear(), now.getMonth() + 1, now.getDate());

    await client`
      INSERT INTO orders (
        id, user_id, provider, provider_order_id, order_type, status,
        subscription_id, plan_id, amount_total, currency,
        metadata, created_at, updated_at
      )
      VALUES (
        ${orderId},
        ${TARGET_USER_ID},
        'stripe',
        ${`manual_${Date.now()}`},
        'subscription_initial',
        'succeeded',
        ${`sub_manual_${Date.now()}`},
        ${plan.id},
        '9.99',
        'usd',
        ${JSON.stringify({
      note: 'Manual fix - yearly subscription credits',
      price: '$9.99/year',
    })},
        NOW(),
        NOW()
      )
    `;
    console.log(`  ✅ Order created: ${orderId}`);

    // 3. Update usage with yearly allocation
    console.log('\n💰 Granting yearly subscription credits...');
    const yearlyDetails = {
      yearlyAllocationDetails: {
        remainingMonths: totalMonths - 1,
        nextCreditDate: nextCreditDate.toISOString(),
        monthlyCredits: monthlyCredits,
        lastAllocatedMonth: `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`,
        relatedOrderId: orderId,
      }
    };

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

    // 4. Insert credit log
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
        'Yearly plan initial credits granted (manual fix - $9.99/year)',
        ${orderId},
        NOW()
      )
    `;
    console.log(`  ✅ Credit log created: +${monthlyCredits} credits`);

    // 5. Verify
    console.log('\n✅ Verifying...');
    const usage = await client`
      SELECT subscription_credits_balance, one_time_credits_balance, balance_jsonb
      FROM usage WHERE user_id = ${TARGET_USER_ID}
    `;
    console.log(`  Subscription Credits: ${usage[0]?.subscription_credits_balance}`);
    console.log(`  One-Time Credits: ${usage[0]?.one_time_credits_balance}`);
    console.log(`  Yearly Details: ${JSON.stringify(usage[0]?.balance_jsonb)}`);

    const orders = await client`
      SELECT id, order_type, status FROM orders WHERE user_id = ${TARGET_USER_ID}
    `;
    console.log(`  Orders: ${orders.length}`);

    console.log('\n🎉 Done!');
    console.log(`\n📊 Summary:`);
    console.log(`  User: ${TARGET_USER_ID}`);
    console.log(`  Order: ${orderId}`);
    console.log(`  Credits Granted: ${monthlyCredits} (this month)`);
    console.log(`  Remaining Months: ${totalMonths - 1}`);
    console.log(`  Total Annual: ${monthlyCredits * totalMonths} credits`);

  } catch (error) {
    console.error('❌ Error:', error);
    throw error;
  } finally {
    await client.end();
  }
}

fixUserYearlyCredits()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
