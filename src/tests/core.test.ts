import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutBody } from "../modules/orders/orders.validation.js";
import { validateCouponBody } from "../modules/coupons/coupons.validation.js";
import { productListQuery } from "../modules/products/products.validation.js";
import { isValidSslcommerzPayment, usdToBdt } from "../modules/payments/sslcommerz.service.js";
import { checkCoupon, effectivePrice, splitCommission } from "../utils/pricing.js";
import { publicProduct } from "../utils/serialize.js";
import { slugify } from "../utils/slug.js";
import { passwordSchema } from "../utils/validation.js";
import type { Coupon, OrderDoc, ProductDoc } from "../types/index.js";

test("effectivePrice prefers a positive discount price", () => {
  assert.equal(effectivePrice({ regularPrice: 100, discountPrice: 80 }), 80);
  assert.equal(effectivePrice({ regularPrice: 100, discountPrice: null }), 100);
  assert.equal(effectivePrice({ regularPrice: 100, discountPrice: 0 }), 100);
});

test("commission split is 10% platform / 90% seller", () => {
  assert.deepEqual(splitCommission(100), { platformCommission: 10, sellerNet: 90 });
  assert.deepEqual(splitCommission(59), { platformCommission: 5.9, sellerNet: 53.1 });
});

const coupon: Coupon = {
  code: "WELCOME10",
  discountType: "percent",
  discountValue: 10,
  expiryDate: new Date(Date.now() + 86400000),
  usageLimit: 5,
  usedCount: 1,
  usedBy: ["buyer-a"],
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

test("coupon validation: percent discount, reuse and expiry", () => {
  assert.deepEqual(checkCoupon(coupon, 200, "buyer-b"), { valid: true, discountAmount: 20 });
  assert.equal(checkCoupon(coupon, 200, "buyer-a").valid, false);
  assert.equal(
    checkCoupon({ ...coupon, expiryDate: new Date(Date.now() - 1000) }, 200, "buyer-b").valid,
    false,
  );
  assert.equal(checkCoupon(undefined, 200, "buyer-b").valid, false);
  assert.equal(checkCoupon({ ...coupon, usedCount: 5 }, 200, "buyer-b").valid, false);
});

test("coupon preview: WELCOME10 math, min-spend, fixed cap, schema strips amounts", () => {
  // 10% of a $59 subtotal, same rounding as order checkout.
  assert.deepEqual(checkCoupon(coupon, 59, "buyer-b"), { valid: true, discountAmount: 5.9 });
  const minSpend = checkCoupon({ ...coupon, minSubtotal: 100 }, 59, "buyer-b");
  assert.equal(minSpend.valid, false);
  assert.match(minSpend.valid ? "" : minSpend.reason, /minimum subtotal of 100/);
  assert.deepEqual(
    checkCoupon({ ...coupon, discountType: "fixed", discountValue: 500 }, 59, "buyer-b"),
    { valid: true, discountAmount: 59 },
  );
  const parsed = validateCouponBody.parse({
    code: " WELCOME10 ",
    items: [{ productId: "a".repeat(24), price: 0.01 }],
    subtotal: 0.01,
    total: 0,
  }) as Record<string, unknown>;
  assert.equal(parsed.code, "WELCOME10");
  assert.equal("subtotal" in parsed, false);
  assert.equal("total" in parsed, false);
  assert.equal("price" in (parsed.items as Record<string, unknown>[])[0], false);
  assert.throws(() => validateCouponBody.parse({ code: "", items: [] }));
});

test("checkout schema defaults gateway to stripe and strips client prices/roles", () => {
  const parsed = checkoutBody.parse({
    items: [{ productId: "a".repeat(24), quantity: 1, price: 0.01 }],
    role: "admin",
  }) as Record<string, unknown>;
  assert.equal(parsed.gateway, "stripe");
  assert.equal("role" in parsed, false);
  assert.equal("price" in (parsed.items as Record<string, unknown>[])[0], false);
  assert.equal(
    checkoutBody.parse({ items: [{ productId: "b".repeat(24) }], gateway: "sslcommerz" }).gateway,
    "sslcommerz",
  );
  assert.throws(() => checkoutBody.parse({ items: [], gateway: "paypal" }));
});

test("product list query coerces numbers and validates sort", () => {
  const parsed = productListQuery.parse({ minPrice: "10", page: "2", sort: "price_asc" });
  assert.equal(parsed.minPrice, 10);
  assert.equal(parsed.page, 2);
  assert.equal(parsed.limit, 12);
  assert.throws(() => productListQuery.parse({ sort: "cheapest" }));
});

test("password schema enforces assignment rule", () => {
  assert.equal(passwordSchema.safeParse("Buyer123").success, true);
  assert.equal(passwordSchema.safeParse("buyer123").success, false);
  assert.equal(passwordSchema.safeParse("BUYER123").success, false);
  assert.equal(passwordSchema.safeParse("Bu1").success, false);
});

test("public product serialization never exposes fileStorageKey", () => {
  const product = {
    _id: "c".repeat(24),
    fileStorageKey: "private/secret.zip",
    regularPrice: 50,
    discountPrice: 40,
  } as unknown as ProductDoc;
  const serialized = publicProduct(product);
  assert.equal("fileStorageKey" in serialized, false);
  assert.equal(serialized.effectivePrice, 40);
});

test("SSLCommerz validation requires VALID status, matching tran_id and amount", () => {
  const order = {
    _id: "d".repeat(24),
    finalAmount: 50,
    gatewayAmount: usdToBdt(50),
  } as unknown as OrderDoc;
  assert.equal(
    isValidSslcommerzPayment(
      { status: "VALID", tran_id: "d".repeat(24), amount: String(usdToBdt(50)) },
      order,
    ),
    true,
  );
  assert.equal(
    isValidSslcommerzPayment(
      { status: "VALID", tran_id: "d".repeat(24), amount: "1.00" },
      order,
    ),
    false,
  );
  assert.equal(
    isValidSslcommerzPayment(
      { status: "FAILED", tran_id: "d".repeat(24), amount: String(usdToBdt(50)) },
      order,
    ),
    false,
  );
  assert.equal(
    isValidSslcommerzPayment(
      { status: "VALIDATED", tran_id: "e".repeat(24), amount: String(usdToBdt(50)) },
      order,
    ),
    false,
  );
});

test("slugify produces url-safe slugs", () => {
  assert.equal(slugify("Nebula Dashboard UI Kit!"), "nebula-dashboard-ui-kit");
});
