import { ObjectId } from "mongodb";
import { categories } from "../../db/collections.js";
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
