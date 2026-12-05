# MISSLAPA AI

A lightweight, responsive static landing site for MISSLAPA AI.

## Pages

- `index.html` — Home and general AI services information
- `terms.html` — Terms and Conditions
- `privacy.html` — Privacy Policy
- `refund.html` — Refund and Cancellation Policy
- `contact.html` — Contact information
- `success.html` — Stripe Checkout return and status confirmation

The site uses plain HTML, CSS, and JavaScript. No build step or runtime dependencies are required. To preview it locally, serve this directory with any static file server or open `index.html` in a browser.

## Stripe subscriptions

The home page loads active recurring products and prices from Stripe at `/api/products`. Each plan creates a hosted Stripe Checkout Session through `/create-checkout-session`; product names, descriptions, recurring amounts, and Price IDs come from Stripe rather than source code. The Pages Functions accept only Live Mode Stripe secret keys and Checkout Session IDs.

Set the three values in the ignored root `.env` for local development. In Cloudflare Pages, configure all three as encrypted secrets. The hosted Checkout redirect does not use the publishable key in browser code.

Register `https://misslapa.ai/api/webhook` in Stripe and subscribe it to `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `payment_intent.succeeded`, and `setup_intent.succeeded`. Configure the endpoint's signing secret as `STRIPE_WEBHOOK_SECRET`.

The webhook validates Stripe signatures and logs supported event IDs and types. This informational site has no user accounts or fulfillment system, so it does not provision access or maintain subscription state.

## Deployment

The site is suitable for Cloudflare Pages static hosting. Publish the repository root as the Pages output directory; no framework or build command is needed.
