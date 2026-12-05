import { jsonResponse } from "../_shared/stripe.js";
import { verifyStripeSignature } from "../_shared/stripe-webhook.js";

const SUPPORTED_EVENTS = new Set([
  "checkout.session.completed",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "payment_intent.succeeded",
  "setup_intent.succeeded",
]);

export async function onRequestPost({ request, env }) {
  if (
    typeof env.STRIPE_WEBHOOK_SECRET !== "string" ||
    !/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET)
  ) {
    return jsonResponse({ error: "Stripe webhooks are not configured." }, 503);
  }

  const payload = await request.text();
  if (payload.length > 1_000_000) {
    return jsonResponse({ error: "Webhook payload is too large." }, 413);
  }

  const isValid = await verifyStripeSignature(
    payload,
    request.headers.get("Stripe-Signature"),
    env.STRIPE_WEBHOOK_SECRET,
  );
  if (!isValid) {
    return jsonResponse({ error: "Invalid Stripe webhook signature." }, 400);
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return jsonResponse({ error: "Invalid webhook event." }, 400);
  }

  if (typeof event.id !== "string" || typeof event.type !== "string" || !event.data?.object) {
    return jsonResponse({ error: "Invalid webhook event." }, 400);
  }

  if (SUPPORTED_EVENTS.has(event.type)) {
    console.log(JSON.stringify({
      eventId: event.id,
      eventType: event.type,
      objectId: typeof event.data.object.id === "string" ? event.data.object.id : null,
    }));
  }

  return jsonResponse({ received: true });
}
