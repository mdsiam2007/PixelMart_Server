import { ObjectId } from "mongodb";
import { categories, products } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { checkCoupon, effectivePrice, roundMoney } from "../../utils/pricing.js";
import type { ValidateCouponBody } from "./coupons.validation.js";
import type { Coupon } from "../../types/index.js";
import { PLATFORM_DOC_SLUG } from "../categories/categories.service.js";

/**
 * Optional 3 — coupons are embedded in a platform document inside the
 * existing `categories` collection, so the mandatory 6-collection design
 * stays unchanged. The document is inactive and never listed publicly.
 */
export async function getPlatformDoc() {
  const existing = await categories().findOne({ slug: PLATFORM_DOC_SLUG });
  if (existing) return existing;
  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    name: "__platform__",
    slug: PLATFORM_DOC_SLUG,
    description: "Internal platform settings (embedded coupons)",
    isActive: false,
    coupons: [] as Coupon[],
    createdAt: now,
    updatedAt: now,
  };
  try {
    await categories().insertOne(doc);
    return doc;
  } catch {
    const raced = await categories().findOne({ slug: PLATFORM_DOC_SLUG });
    if (!raced) throw new Error("Could not initialise platform document");
    return raced;
  }
}

export async function listCoupons(): Promise<Coupon[]> {
  const doc = await getPlatformDoc();
  return doc.coupons ?? [];
}

export async function findCoupon(code: string): Promise<Coupon | undefined> {
  const coupons = await listCoupons();
  return coupons.find((c) => c.code.toUpperCase() === code.trim().toUpperCase());
}

export async function saveCoupons(coupons: Coupon[]): Promise<void> {
  const doc = await getPlatformDoc();
  await categories().updateOne(
    { _id: doc._id },
    { $set: { coupons, updatedAt: new Date() } },
  );
}

export async function markCouponUsed(code: string, buyerId: string): Promise<void> {
  const coupons = await listCoupons();
  const coupon = coupons.find((c) => c.code.toUpperCase() === code.toUpperCase());
  if (!coupon || coupon.usedBy.includes(buyerId)) return;
  coupon.usedCount += 1;
  coupon.usedBy.push(buyerId);
  coupon.updatedAt = new Date();
  await saveCoupons(coupons);
}

/**
 * Preview a coupon against the buyer's cart without consuming it.
 * The subtotal is recomputed from real product prices in the database —
 * client-sent amounts are never trusted (they are not in the schema).
 * Uses the exact same checkCoupon logic as order checkout.
 */
export async function validateCoupon(buyerId: string, input: ValidateCouponBody) {
  const merged = new Map<string, number>();
  for (const item of input.items) {
    merged.set(item.productId, Math.min(5, (merged.get(item.productId) ?? 0) + item.quantity));
  }
  const productDocs = await products()
    .find({ _id: { $in: [...merged.keys()].map((id) => new ObjectId(id)) }, status: "approved" })
    .toArray();
  if (productDocs.length !== merged.size) {
    throw new ApiError(400, "One or more products are unavailable for purchase");
  }
  const subtotal = roundMoney(
    productDocs.reduce(
      (sum, product) => sum + effectivePrice(product) * (merged.get(String(product._id)) ?? 1),
      0,
    ),
  );

  const coupon = await findCoupon(input.code);
  if (!coupon) throw new ApiError(404, "Coupon code is not valid");
  const check = checkCoupon(coupon, subtotal, buyerId);
  if (!check.valid) throw new ApiError(400, check.reason);

  return {
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    discountAmount: check.discountAmount,
    subtotal,
    total: roundMoney(subtotal - check.discountAmount),
    currency: "USD",
  };
}
