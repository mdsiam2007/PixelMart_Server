import { env } from "../../config/env.js";
import type { OrderDoc } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";
import { roundMoney } from "../../utils/pricing.js";

/**
 * SSLCommerz integration — fully credential-ready.
 * Md only needs to set SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWD (and
 * SSLCOMMERZ_IS_LIVE=true for production) in the server environment; no
 * code change is required. Until then, choosing this gateway returns a
 * clean 503 and Stripe keeps working.
 */

export function sslcommerzConfigured(): boolean {
  return Boolean(env.sslcommerzStoreId && env.sslcommerzStorePasswd);
}

function baseUrl(): string {
  return env.sslcommerzIsLive
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";
}

function requireConfig(): { storeId: string; storePasswd: string } {
  if (!env.sslcommerzStoreId || !env.sslcommerzStorePasswd) {
    throw new ApiError(503, "SSLCommerz is not configured yet");
  }
  return { storeId: env.sslcommerzStoreId, storePasswd: env.sslcommerzStorePasswd };
}

export function usdToBdt(amountUsd: number): number {
  return roundMoney(amountUsd * env.usdToBdtRate);
}

export async function createSslcommerzSession(
  order: OrderDoc,
  buyer: { name: string; email: string; phone?: string },
): Promise<{ checkoutUrl: string; tranId: string; amountBdt: number }> {
  const { storeId, storePasswd } = requireConfig();
  const orderId = String(order._id);
  const amountBdt = usdToBdt(order.finalAmount);
  const apiBase = env.betterAuthUrl.replace(/\/$/, "");

  const form = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePasswd,
    total_amount: amountBdt.toFixed(2),
    currency: "BDT",
    tran_id: orderId,
    success_url: `${apiBase}/api/payments/sslcommerz/success`,
    fail_url: `${apiBase}/api/payments/sslcommerz/fail`,
    cancel_url: `${apiBase}/api/payments/sslcommerz/cancel`,
    ipn_url: `${apiBase}/api/payments/sslcommerz/ipn`,
    cus_name: buyer.name || "PixelMart Buyer",
    cus_email: buyer.email,
    cus_add1: "Dhaka",
    cus_city: "Dhaka",
    cus_country: "Bangladesh",
    cus_phone: buyer.phone || "01700000000",
    shipping_method: "NO",
    product_name: order.items.map((i) => i.title).join(", ").slice(0, 255),
    product_category: "Digital Product",
    product_profile: "non-physical-goods",
    value_a: orderId,
    value_b: order.buyerId,
  });

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  } catch {
    throw new ApiError(502, "SSLCommerz is unreachable right now, please try Stripe or retry later");
  }
  const data = (await response.json().catch(() => null)) as
    | { status?: string; GatewayPageURL?: string; failedreason?: string }
    | null;
  if (!data || data.status !== "SUCCESS" || !data.GatewayPageURL) {
    throw new ApiError(
      502,
      `SSLCommerz session could not be created${data?.failedreason ? `: ${data.failedreason}` : ""}`,
    );
  }
  return { checkoutUrl: data.GatewayPageURL, tranId: orderId, amountBdt };
}

export interface SslcommerzValidation {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string;
  currency_amount?: string;
  currency?: string;
  bank_tran_id?: string;
  card_type?: string;
  [key: string]: unknown;
}

/**
 * Server-to-server validation. A callback/IPN alone is never trusted:
 * the order is only marked paid when this API returns VALID/VALIDATED
 * and tran_id + amount match the stored order.
 */
export async function validateSslcommerzPayment(valId: string): Promise<SslcommerzValidation> {
  const { storeId, storePasswd } = requireConfig();
  const url =
    `${baseUrl()}/validator/api/validationserverAPI.php` +
    `?val_id=${encodeURIComponent(valId)}` +
    `&store_id=${encodeURIComponent(storeId)}` +
    `&store_passwd=${encodeURIComponent(storePasswd)}&format=json`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new ApiError(502, "SSLCommerz validation is unreachable right now");
  }
  const data = (await response.json().catch(() => null)) as SslcommerzValidation | null;
  if (!data) throw new ApiError(502, "SSLCommerz validation returned an unreadable response");
  return data;
}

export function isValidSslcommerzPayment(
  validation: SslcommerzValidation,
  order: OrderDoc,
): boolean {
  if (validation.status !== "VALID" && validation.status !== "VALIDATED") return false;
  if (validation.tran_id !== String(order._id)) return false;
  const expected = order.gatewayAmount ?? usdToBdt(order.finalAmount);
  const paid = Number(validation.amount ?? validation.currency_amount);
  if (!Number.isFinite(paid) || Math.abs(paid - expected) > 0.01) return false;
  return true;
}
