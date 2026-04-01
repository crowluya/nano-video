import postgres from 'postgres';
import * as dotenv from 'dotenv';
import { resolve } from 'path';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });

const USER_ID = 'ace5982e-7088-495c-ab48-79c73507c3a4';
const AMOUNT = 1000;

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set');
  }

  const client = postgres(connectionString);

  try {
    await client.begin(async (tx) => {
      // Lock usage row to avoid race conditions
      const usageRows = await tx`
        SELECT one_time_credits_balance, subscription_credits_balance
        FROM usage
        WHERE user_id = ${USER_ID}
        FOR UPDATE
      `;

      if (usageRows.length === 0) {
        throw new Error(`No usage row found for user ${USER_ID}`);
      }

      const beforeOneTime = Number(usageRows[0].one_time_credits_balance);
      const beforeSub = Number(usageRows[0].subscription_credits_balance);
      const afterOneTime = beforeOneTime + AMOUNT;

      await tx`
        UPDATE usage
        SET one_time_credits_balance = ${afterOneTime},
            updated_at = NOW()
        WHERE user_id = ${USER_ID}
      `;

      await tx`
        INSERT INTO credit_logs (
          id,
          user_id,
          amount,
          one_time_balance_after,
          subscription_balance_after,
          type,
          notes,
          related_order_id,
          created_at
        )
        VALUES (
          ${crypto.randomUUID()},
          ${USER_ID},
          ${AMOUNT},
          ${afterOneTime},
          ${beforeSub},
          'compensation',
          'Credit compensation for delayed subscription credit update',
          NULL,
          NOW()
        )
      `;

      console.log('✅ Compensation applied');
      console.log(`  One-time credits: ${beforeOneTime} -> ${afterOneTime}`);
      console.log(`  Subscription credits (unchanged): ${beforeSub}`);
    });
  } finally {
    await client.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Failed to apply compensation:', err);
    process.exit(1);
  });
