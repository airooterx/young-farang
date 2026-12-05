import {
  hasStripeSecret,
  jsonResponse,
  StripeApiError,
  stripeRequest,
} from "../_shared/stripe.js";

export async function onRequestGet({ request, env }) {
  if (!hasStripeSecret(env)) {
    return jsonResponse({ error: "Checkout is not configured." }, 503);
  }

  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (!sessionId || !/^cs_(?:test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    return jsonResponse({ error: "A valid Checkout Session is required." }, 400);
  }

  try {
    const session = await stripeRequest(
      env.STRIPE_SECRET_KEY,
      `checkout/sessions/${encodeURIComponent(sessionId)}`,
    );
    if (session.mode !== "subscription") {
      return jsonResponse({ error: "This is not a subscription Checkout Session." }, 404);
    }

    return jsonResponse({
      status: session.status,
      paymentStatus: session.payment_status,
    });
  } catch (error) {
    if (error instanceof StripeApiError && error.status === 404) {
      return jsonResponse({ error: "Checkout Session not found." }, 404);
    }
    console.error("Unable to verify a Stripe Checkout Session.", error);
    return jsonResponse({ error: "Checkout status is temporarily unavailable." }, 502);
  }
}
