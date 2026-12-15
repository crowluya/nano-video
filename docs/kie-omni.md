## Gemini Omni 1.2 Flash

Both video endpoints accept the same payload. Use a fresh Idempotency-Key per user action and reuse it on network retries. PostgreSQL serializes the debit and checks the user's last five minutes of usage under the same lock. A duplicate does not create a second job. It does not replay the first response.

The default is 720p for 8 seconds, costing 100 credits. The application accepts whole seconds as strings and sends an integer to Kie. Text, first frame and up to six reference images support 3–15 seconds. Paired first and last frames support 3–10 seconds. See config/credits.ts for the per-second rates. Each job rounds up once. The 360p draft remains four seconds and costs 25 credits. Existing tasks retain their provider model in the debit log. Older records without a model use the polling client's model hint. Older records without a debit split retain the historical subscription refund policy.

## Images

Nano Banana 3 is the default at 2K. Nano Banana Pro supports 1K and 2K at 60 credits, or 4K at 80 credits. Both models use the same task store and verify completion with Kie before settlement. See [Omni 1.2](https://docs.kie.ai/market/google/gemini-omni-flash-1-2) and [Nano Banana Pro](https://kie.ai/nano-banana-pro).

## Environment

- Configure KIE_API_KEY, a public HTTPS NEXT_PUBLIC_SITE_URL and the matching KIE_WEBHOOK_HMAC_KEY. The callback path is /api/kie/callback. The signature covers only the task ID and timestamp. The server retrieves the result from Kie before settlement.
- Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME and a public HTTPS R2_PUBLIC_URL. Allow PUT and Content-Type from the site origin in the bucket CORS rules. Verify a signed upload and an unauthenticated read from outside the network. Apply a retention policy for video-inputs/ that allows time for Kie to read the objects. Studio also needs browser read access to source images.
- Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for upload throttling. The generation debit guard does not depend on Redis.
- Local development without R2 accepts inline images within a 3 MiB total request. Set NEXT_PUBLIC_PRICING_PATH as in .env.example before building.

## Verification

Use an empty local PostgreSQL database with a name starting with omni_ or test_. Set DATABASE_URL to that database, initialize it with pnpm exec drizzle-kit push, and set VIDEO_TEST_DATABASE_URL to the same URL for pnpm test:video. Without VIDEO_TEST_DATABASE_URL the PostgreSQL suite skips. All generation requests in these tests use a mocked transport.

## Reconciliation

Investigate CRITICAL video mapping failure and Unresolved Kie callback messages. Check the authoritative task state, task_credit_mappings and the original credit log before manual intervention. A returned task ID means the upstream job may already be running. Never resubmit it automatically. Callback processing has bounded retries and always acknowledges delivery. If all attempts fail and the browser is closed, reconciliation may require a later status request. A timeout before a task ID is received triggers an immediate refund and may still incur an upstream charge.
