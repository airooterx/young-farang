import {
  hasStripeSecret,
  jsonResponse,
  StripeApiError,
  stripeRequest,
} from "./_shared/stripe.js";

const SUCCESS_URL = "https://misslapa.ai/success.html?session_id={CHECKOUT_SESSION_ID}";
const CANCEL_URL = "https://misslapa.ai/?checkout=cancelled#plans";

export async function onRequestPost({ request, env }) {
  if (!hasStripeSecret(env)) {
    return new Response("Checkout is not configured.", { status: 503 });
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response("Invalid request origin.", { status: 403 });
  }

  let priceId;
  try {
    priceId = (await request.formData()).get("price_id");
  } catch {
    return new Response("A valid subscription plan is required.", { status: 400 });
  }

  if (typeof priceId !== "string" || !/^price_[A-Za-z0-9]+$/.test(priceId)) {
    return new Response("A valid subscription plan is required.", { status: 400 });
  }

  try {
    const price = await stripeRequest(
      env.STRIPE_SECRET_KEY,
      `prices/${encodeURIComponent(priceId)}?expand%5B%5D=product`,
    );
    const amount = price.unit_amount_decimal ?? price.unit_amount;
    if (
      price.active !== true ||
      price.type !== "recurring" ||
      !price.recurring ||
      !price.product ||
      typeof price.product !== "object" ||
      price.product.active !== true ||
      amount === null ||
      amount === undefined
    ) {
      return new Response("This subscription plan is no longer available.", { status: 400 });
    }

    const parameters = new URLSearchParams({
      mode: "subscription",
      ui_mode: "hosted_page",
      success_url: SUCCESS_URL,
      cancel_url: CANCEL_URL,
      "line_items[0][price]": priceId,
      "line_items[0][quantity]": "1",
      billing_address_collection: "auto",
      payment_method_collection: "always",
      allow_promotion_codes: "true",
      submit_type: "subscribe",
      integration_identifier: "hosted_web_0001",
      origin_context: "web",
      "branding_settings[background_color]": "#ffffff",
      "branding_settings[button_color]": "#0074d4",
      "branding_settings[font_family]": "default",
      "branding_settings[border_style]": "rounded",
    });
    const session = await stripeRequest(env.STRIPE_SECRET_KEY, "checkout/sessions", {
      method: "POST",
      body: parameters,
    });

    if (typeof session.url !== "string" || !session.url.startsWith("https://")) {
      throw new Error("Stripe did not return a hosted Checkout URL.");
    }

    return new Response(null, {
      status: 303,
      headers: {
        "Cache-Control": "no-store",
        Location: session.url,
      },
    });
  } catch (error) {
    if (error instanceof StripeApiError && error.status === 404) {
      return new Response("This subscription plan is no longer available.", { status: 400 });
    }
    console.error("Unable to create a Stripe Checkout Session.", error);
    return new Response("Checkout is temporarily unavailable. Please try again later.", {
      status: 502,
    });
  }
}
