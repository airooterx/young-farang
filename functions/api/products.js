import { hasStripeSecret, jsonResponse, stripeRequest } from "../_shared/stripe.js";

export async function onRequestGet({ env }) {
  if (!hasStripeSecret(env)) {
    return jsonResponse({ error: "Subscription plans are not configured." }, 503);
  }

  try {
    const prices = [];
    let startingAfter;

    do {
      const query = new URLSearchParams({
        active: "true",
        limit: "100",
        type: "recurring",
      });
      query.append("expand[]", "data.product");
      if (startingAfter) query.set("starting_after", startingAfter);

      const page = await stripeRequest(env.STRIPE_SECRET_KEY, `prices?${query}`);
      prices.push(...page.data);

      if (!page.has_more) break;
      const lastPrice = page.data[page.data.length - 1];
      if (!lastPrice?.id || lastPrice.id === startingAfter) {
        throw new Error("Stripe returned an invalid price pagination cursor.");
      }
      startingAfter = lastPrice.id;
    } while (true);

    const activePrices = prices.flatMap((price) => {
      const product = price.product;
      const amount = price.unit_amount_decimal ?? price.unit_amount;
      if (
        price.active !== true ||
        price.type !== "recurring" ||
        !price.recurring ||
        !product ||
        typeof product !== "object" ||
        product.active !== true ||
        product.deleted === true ||
        typeof product.name !== "string" ||
        product.name.trim() === "" ||
        amount === null ||
        amount === undefined ||
        typeof price.currency !== "string"
      ) {
        return [];
      }

      return [{
        priceId: price.id,
        productName: product.name,
        description: product.description ?? "",
        amountMinorUnits: String(amount),
        currency: price.currency,
        interval: price.recurring.interval,
        intervalCount: price.recurring.interval_count,
      }];
    });

    return jsonResponse({ prices: activePrices });
  } catch (error) {
    console.error("Unable to load subscription plans from Stripe.", error);
    return jsonResponse({ error: "Subscription plans are temporarily unavailable." }, 502);
  }
}
