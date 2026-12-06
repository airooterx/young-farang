# MISSLAPA AI

A lightweight, responsive static landing site for MISSLAPA AI.

## Pages

- `index.html` — Home and general AI services information
- `terms.html` — Terms and Conditions
- `privacy.html` — Privacy Policy
- `refund.html` — Refund and Cancellation Policy
- `contact.html` — Contact information
- `success.html` — Stripe Checkout return and status confirmation
- The home page includes the Miss Lapa AI chat assistant.

The site uses plain HTML, CSS, and JavaScript. No build step or runtime dependencies are required. To preview it locally, serve this directory with any static file server or open `index.html` in a browser.

## Stripe subscriptions

The home page loads active recurring products and prices from Stripe at `/api/products`. Each plan creates a hosted Stripe Checkout Session through `/create-checkout-session`; product names, descriptions, recurring amounts, and Price IDs come from Stripe rather than source code. The Pages Functions accept only Live Mode Stripe secret keys and Checkout Session IDs.

Set the three values in the ignored root `.env` for local development. In Cloudflare Pages, configure all three as encrypted secrets. The hosted Checkout redirect does not use the publishable key in browser code.

Register `https://misslapa.ai/api/webhook` in Stripe and subscribe it to `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `payment_intent.succeeded`, and `setup_intent.succeeded`. Configure the endpoint's signing secret as `STRIPE_WEBHOOK_SECRET`.

The webhook validates Stripe signatures and logs supported event IDs and types. This informational site has no user accounts or fulfillment system, so it does not provision access or maintain subscription state.

## Miss Lapa AI chatbot

The floating chatbot uses the Mistral chat completions API through the `/api/chat` Pages Function. Its API key is server-only and belongs in the ignored root `.env` as `MISTRAL_API_KEY`; configure the same value as an encrypted Cloudflare Pages secret. The chatbot uses the cost-efficient `ministral-3b-latest` model, streams responses, and keeps conversation history in the current page session only.

The assistant supports general Q&A, writing, translation, summarization, basic coding, calculations, public web search, and public webpage summaries. Its server-side guidance adapts to the user's language and tone: warm and lightly playful by default, charming or poetic when welcomed, and focused and professional for technical, business, serious, or neutral requests. It understands emoji-only and mixed-language messages without overusing emojis and maintains clear AI identity and boundaries. Search tries DuckDuckGo's public HTML results and falls back to Wikipedia's public API if those results are unavailable. Webpage fetching accepts public HTTP/HTTPS pages only, blocks IP-literal and local hosts, checks redirects, and caps response size at 1.5 MB. Requests are limited to four per minute and 24 per day per client IP, with message, history, and output-size limits. Rate-limit counters are in memory per Pages Function isolate; they are best-effort limits, not a global usage quota.

## Deployment

The site is suitable for Cloudflare Pages static hosting. Publish the repository root as the Pages output directory; no framework or build command is needed.
