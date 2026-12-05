import assert from "node:assert/strict";
import test from "node:test";
import { onRequestGet as listProducts } from "../functions/api/products.js";
import { onRequestGet as getCheckoutSession } from "../functions/api/checkout-session.js";
import { onRequestPost as createCheckoutSession } from "../functions/create-checkout-session.js";
import { onRequestPost as receiveWebhook } from "../functions/api/webhook.js";
import { verifyStripeSignature } from "../functions/_shared/stripe-webhook.js";

async function withMockedFetch(mock, callback) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function price(id, name, amount) {
  return {
    id,
    active: true,
    type: "recurring",
    unit_amount: amount,
    unit_amount_decimal: null,
    currency: "usd",
    recurring: { interval: "month", interval_count: 1 },
    product: { active: true, deleted: false, name, description: "Loaded from Stripe" },
  };
}

async function signatureFor(payload, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`)),
  );
  const hex = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { timestamp, header: `t=${timestamp},v1=${hex}` };
}

test("catalog returns active recurring prices from every Stripe page", async () => {
  const requestedCursors = [];
  const response = await withMockedFetch(async (url) => {
    const query = new URL(url).searchParams;
    assert.equal(query.get("active"), "true");
    assert.equal(query.get("type"), "recurring");
    assert.equal(query.get("expand[]"), "data.product");
    requestedCursors.push(query.get("starting_after"));
    if (requestedCursors.length === 1) {
      return Response.json({ data: [price("price_alpha", "Dynamic plan A", 2500)], has_more: true });
    }
    return Response.json({ data: [price("price_beta", "Dynamic plan B", 5000)], has_more: false });
  }, () => listProducts({
    env: { STRIPE_SECRET_KEY: "sk_live_example" },
    request: new Request("https://misslapa.ai/api/products"),
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(requestedCursors, [null, "price_alpha"]);
  assert.deepEqual((await response.json()).prices.map((item) => item.productName), [
    "Dynamic plan A",
    "Dynamic plan B",
  ]);
});

test("Live Mode endpoints reject test-mode credentials and session IDs", async () => {
  const catalog = await listProducts({
    env: { STRIPE_SECRET_KEY: "sk_test_example" },
    request: new Request("https://misslapa.ai/api/products"),
  });
  const checkout = await getCheckoutSession({
    env: { STRIPE_SECRET_KEY: "sk_live_example" },
    request: new Request("https://misslapa.ai/api/checkout-session?session_id=cs_test_example"),
  });

  assert.equal(catalog.status, 503);
  assert.equal(checkout.status, 400);
});

test("checkout validates the Stripe price and redirects to hosted Checkout", async () => {
  const response = await withMockedFetch(async (url, options) => {
    const parsedUrl = new URL(url);
    assert.equal(options.headers.get("Stripe-Version"), "2026-11-18.endive");
    if (parsedUrl.pathname === "/v1/prices/price_alpha") {
      return Response.json(price("price_alpha", "Dynamic plan A", 2500));
    }

    assert.equal(parsedUrl.pathname, "/v1/checkout/sessions");
    const body = new URLSearchParams(options.body);
    assert.equal(body.get("mode"), "subscription");
    assert.equal(body.get("ui_mode"), "hosted_page");
    assert.equal(body.get("line_items[0][price]"), "price_alpha");
    assert.equal(body.get("line_items[0][quantity]"), "1");
    assert.equal(body.get("submit_type"), "subscribe");
    assert.equal(body.get("allow_promotion_codes"), "false");
    return Response.json({ url: "https://checkout.stripe.com/c/pay/cs_live_example" });
  }, () => createCheckoutSession({
    env: { STRIPE_SECRET_KEY: "sk_live_example" },
    request: new Request("https://misslapa.ai/create-checkout-session", {
      method: "POST",
      headers: { Origin: "https://misslapa.ai" },
      body: new URLSearchParams({ price_id: "price_alpha" }),
    }),
  }));

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "https://checkout.stripe.com/c/pay/cs_live_example");
});

test("checkout rejects invalid Price IDs and cross-origin requests", async () => {
  const request = (origin, priceId) => new Request("https://misslapa.ai/create-checkout-session", {
    method: "POST",
    headers: { Origin: origin },
    body: new URLSearchParams({ price_id: priceId }),
  });
  const env = { STRIPE_SECRET_KEY: "sk_live_example" };

  const invalidPrice = await createCheckoutSession({
    env,
    request: request("https://misslapa.ai", "prod_not_a_price"),
  });
  const crossOrigin = await createCheckoutSession({
    env,
    request: request("https://attacker.example", "price_alpha"),
  });

  assert.equal(invalidPrice.status, 400);
  assert.equal(crossOrigin.status, 403);
});

test("checkout status endpoint returns only the subscription payment state", async () => {
  const response = await withMockedFetch(async () => Response.json({
    mode: "subscription",
    status: "complete",
    payment_status: "paid",
    customer_email: "not-returned@example.test",
  }), () => getCheckoutSession({
    env: { STRIPE_SECRET_KEY: "sk_live_example" },
    request: new Request("https://misslapa.ai/api/checkout-session?session_id=cs_live_example"),
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "complete", paymentStatus: "paid" });
});

test("webhook accepts valid signatures and rejects tampered or stale signatures", async () => {
  const secret = "whsec_example";
  const payload = JSON.stringify({
    id: "evt_live_example",
    type: "checkout.session.completed",
    data: { object: { id: "cs_live_example" } },
  });
  const signed = await signatureFor(payload, secret);
  assert.equal(await verifyStripeSignature(payload, signed.header, secret), true);
  assert.equal(await verifyStripeSignature(`${payload} `, signed.header, secret), false);

  const stale = await signatureFor(payload, secret, signed.timestamp - 301);
  assert.equal(await verifyStripeSignature(payload, stale.header, secret), false);

  const response = await receiveWebhook({
    env: { STRIPE_WEBHOOK_SECRET: secret },
    request: new Request("https://misslapa.ai/api/webhook", {
      method: "POST",
      headers: { "Stripe-Signature": signed.header },
      body: payload,
    }),
  });
  assert.equal(response.status, 200);
});
