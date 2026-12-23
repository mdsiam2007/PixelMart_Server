import type { Coupon } from "../types/index.js";

export const PLATFORM_COMMISSION_RATE = 0.1;

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function effectivePrice(product: { regularPrice: number; discountPrice?: number | null }): number {
  return product.discountPrice != null && product.discountPrice > 0
    ? product.discountPrice
    : product.regularPrice;
}

export function splitCommission(grossAmount: number): { platformCommission: number; sellerNet: number } {
  const platformCommission = roundMoney(grossAmount * PLATFORM_COMMISSION_RATE);
  return { platformCommission, sellerNet: roundMoney(grossAmount - platformCommission) };
}

export type CouponCheck =
  | { valid: true; discountAmount: number }
  | { valid: false; reason: string };

export function checkCoupon(
  coupon: Coupon | undefined,
  subtotal: number,
  buyerId: string,
  now: Date = new Date(),
): CouponCheck {
  if (!coupon) return { valid: false, reason: "Coupon code is not valid" };
  if (!coupon.isActive) return { valid: false, reason: "Coupon is not active" };
  if (new Date(coupon.expiryDate).getTime() < now.getTime()) {
    return { valid: false, reason: "Coupon has expired" };
  }
  if (coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, reason: "Coupon usage limit has been reached" };
  }
  if (coupon.usedBy.includes(buyerId)) {
    return { valid: false, reason: "You have already used this coupon" };
  }
  if (coupon.minSubtotal != null && subtotal < coupon.minSubtotal) {
    return { valid: false, reason: `Coupon requires a minimum subtotal of ${coupon.minSubtotal}` };
  }
  const raw =
    coupon.discountType === "percent" ? (subtotal * coupon.discountValue) / 100 : coupon.discountValue;
  return { valid: true, discountAmount: roundMoney(Math.min(raw, subtotal)) };
}
