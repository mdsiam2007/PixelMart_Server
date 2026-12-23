import type { ProductDoc, UserDoc } from "../types/index.js";
import { effectivePrice } from "./pricing.js";

export function idString(value: unknown): string {
  return value != null ? String(value) : "";
}

/** Public product shape — fileStorageKey is NEVER included. */
export function publicProduct(
  product: ProductDoc & { sellerName?: string; categoryName?: string; sellerVerified?: boolean },
): Record<string, unknown> {
  const { fileStorageKey: _private, _id, ...rest } = product;
  return {
    ...rest,
    _id: idString(_id),
    id: idString(_id),
    effectivePrice: effectivePrice(product),
  };
}

/** Owner/admin product shape — includes the private storage key. */
export function privateProduct(product: ProductDoc): Record<string, unknown> {
  return { ...product, _id: idString(product._id), id: idString(product._id), effectivePrice: effectivePrice(product) };
}

export function publicUser(user: UserDoc): Record<string, unknown> {
  return {
    id: idString(user._id),
    name: user.name,
    email: user.email,
    profileImage: user.profileImage ?? null,
    phone: user.phone ?? "",
    bio: user.bio ?? "",
    role: user.role ?? "buyer",
    status: user.status ?? "active",
    sellerApplication: user.sellerApplication ?? { status: "none" },
    sellerVerification: user.sellerVerification ?? { status: "none", verifiedBadge: false },
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
