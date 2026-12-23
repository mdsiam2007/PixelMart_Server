import Stripe from "stripe";
import { env } from "../../config/env.js";
import type { OrderDoc } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";

let stripe: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(env.stripeSecretKey);
}

export function getStripe(): Stripe {
  if (!env.stripeSecretKey) {
    throw new ApiError(503, "Stripe is not configured yet");
  }
  if (!stripe) stripe = new Stripe(env.stripeSecretKey);
  return stripe;
}

export async function createStripeCheckoutSession(
  order: OrderDoc,
  buyerEmail: string,
): Promise<{ sessionId: string; checkoutUrl: string }> {
  const client = getStripe();
  const orderId = String(order._id);
  // Discount is applied proportionally through a single adjustment line so
  // the charged total always equals order.finalAmount.
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = order.items.map((item) => ({
    quantity: item.quantity,
    price_data: {
      currency: "usd",
      unit_amount: Math.round(item.unitPrice * 100),
      product_data: { name: item.title },
    },
  }));
  const session = await client.checkout.sessions.create({
    mode: "payment",
    customer_email: buyerEmail,
    line_items: lineItems,
    discounts:
      order.discountAmount > 0
        ? [
            {
              coupon: (
                await client.coupons.create({
                  amount_off: Math.round(order.discountAmount * 100),
                  currency: "usd",
                  duration: "once",
                  name: order.couponCode ?? "PixelMart discount",
                })
              ).id,
            },
          ]
        : undefined,
    metadata: { orderId, buyerId: order.buyerId },
    success_url: `${env.clientUrl}/payment/success?orderId=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.clientUrl}/payment/cancelled?orderId=${orderId}`,
  });
  if (!session.url) throw new ApiError(502, "Stripe did not return a checkout URL");
  return { sessionId: session.id, checkoutUrl: session.url };
}

export function verifyStripeWebhook(rawBody: Buffer, signature: string): Stripe.Event {
  if (!env.stripeWebhookSecret) {
    throw new ApiError(503, "Stripe webhook secret is not configured yet");
  }
  return getStripe().webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
}

export async function retrieveStripeSession(sessionId: string): Promise<Stripe.Checkout.Session> {
  return getStripe().checkout.sessions.retrieve(sessionId);
}
