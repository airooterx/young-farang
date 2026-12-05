export const STRIPE_API_VERSION = "2026-11-18.endive";

export class StripeApiError extends Error {
  constructor(status) {
    super(`Stripe API request failed with status ${status}.`);
    this.status = status;
  }
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

export function hasStripeSecret(env) {
  return typeof env.STRIPE_SECRET_KEY === "string" &&
    /^(?:sk|rk)_(?:test|live)_/.test(env.STRIPE_SECRET_KEY);
}

export async function stripeRequest(secret, path, { method = "GET", body } = {}) {
  const headers = new Headers({
    Accept: "application/json",
    Authorization: `Bearer ${secret}`,
    "Stripe-Version": STRIPE_API_VERSION,
  });

  if (body !== undefined) {
    headers.set("Content-Type", "application/x-www-form-urlencoded");
  }

  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers,
    body,
  });
  const data = await response.json();

  if (!response.ok) {
    throw new StripeApiError(response.status);
  }

  return data;
}
