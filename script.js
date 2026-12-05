const menuButton = document.querySelector(".menu-toggle");
const navigation = document.querySelector(".site-nav");

if (menuButton && navigation) {
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    navigation.classList.toggle("is-open", !expanded);
  });
}

document.querySelectorAll("[data-year]").forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

const catalog = document.querySelector("#subscription-catalog");
const catalogStatus = document.querySelector("#catalog-status");

function formatSubscriptionPrice(price) {
  const currency = price.currency.toUpperCase();
  const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency });
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits;
  const amount = Number(price.amountMinorUnits) / (10 ** fractionDigits);
  return formatter.format(amount);
}

function recurringInterval(price) {
  const count = Number(price.intervalCount) || 1;
  const unit = count === 1 ? price.interval : `${price.interval}s`;
  return count === 1 ? `Every ${unit}` : `Every ${count} ${unit}`;
}

function createSubscriptionCard(price) {
  const card = document.createElement("article");
  card.className = "subscription-card";

  const heading = document.createElement("h3");
  heading.textContent = price.productName;
  card.append(heading);

  if (price.description) {
    const description = document.createElement("p");
    description.className = "subscription-description";
    description.textContent = price.description;
    card.append(description);
  }

  const amount = document.createElement("p");
  amount.className = "subscription-price";
  amount.textContent = formatSubscriptionPrice(price);
  card.append(amount);

  const interval = document.createElement("p");
  interval.className = "subscription-interval";
  interval.textContent = recurringInterval(price);
  card.append(interval);

  const form = document.createElement("form");
  form.className = "subscription-form";
  form.method = "POST";
  form.action = "/create-checkout-session";

  const priceId = document.createElement("input");
  priceId.type = "hidden";
  priceId.name = "price_id";
  priceId.value = price.priceId;
  form.append(priceId);

  const button = document.createElement("button");
  button.className = "button button-dark";
  button.type = "submit";
  button.textContent = "Continue to secure checkout";
  form.addEventListener("submit", () => {
    button.disabled = true;
    button.textContent = "Redirecting to Stripe…";
  });
  form.append(button);
  card.append(form);

  return card;
}

if (catalog && catalogStatus) {
  fetch("/api/products", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
      return response.json();
    })
    .then((data) => {
      if (!Array.isArray(data.prices)) throw new Error("Stripe returned an invalid catalog.");
      if (data.prices.length === 0) {
        catalogStatus.textContent = "There are no active subscription plans available right now.";
        return;
      }

      catalog.replaceChildren(...data.prices.map(createSubscriptionCard));
      catalogStatus.textContent = "Choose a plan to continue to secure Stripe Checkout.";
    })
    .catch((error) => {
      console.error("Unable to load subscription plans.", error);
      catalogStatus.textContent = "Subscription plans are temporarily unavailable. Please try again later.";
    });
}

const checkoutSuccess = document.querySelector("[data-checkout-success]");
if (checkoutSuccess) {
  const status = checkoutSuccess.querySelector("#checkout-status");
  const sessionId = new URLSearchParams(window.location.search).get("session_id");

  if (!sessionId) {
    status.textContent = "No checkout session was provided. You can return to the subscription plans.";
  } else {
    fetch(`/api/checkout-session?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Checkout status request failed (${response.status}).`);
        return response.json();
      })
      .then((session) => {
        if (session.status === "complete" && ["paid", "no_payment_required"].includes(session.paymentStatus)) {
          status.textContent = "Payment confirmed. Thank you for subscribing.";
        } else if (session.status === "complete") {
          status.textContent = "Checkout is complete and payment is still processing. Please check again shortly.";
        } else {
          status.textContent = "This checkout session is not marked complete. You can try again from the plans page.";
        }
      })
      .catch((error) => {
        console.error("Unable to verify Stripe Checkout status.", error);
        status.textContent = "We couldn't confirm the checkout right now. Please contact us if you need help.";
      });
  }
}
