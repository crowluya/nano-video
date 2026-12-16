import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/pilot-inquiry/route";

test("pilot-inquiry rejects invalid email and accepts valid pilot submission", async () => {
  const badReq = new Request("http://localhost/api/pilot-inquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "not-an-email",
      pack: "sku-zero-distortion",
      storeOrAssetUrl: "https://example.com/product",
    }),
  });
  const badRes = await POST(badReq);
  assert.equal(badRes.status, 400);

  const goodReq = new Request("http://localhost/api/pilot-inquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "founder@example-store.com",
      pack: "hook-variants-10x",
      storeOrAssetUrl: "https://example-store.com/products/vitamin-c",
      skuOrVideoCount: "35 SKUs, $15k/mo Meta",
      notes: "Keep front label completely sharp",
      utmSource: "reddit_facebookads",
    }),
  });
  const goodRes = await POST(goodReq);
  assert.equal(goodRes.status, 200);
  const body = await goodRes.json();
  assert.equal(body.success, true);
  assert.match(body.data.referenceId, /^NV-[A-Z0-9]+$/);
  assert.equal(body.data.price, "$79");
});
