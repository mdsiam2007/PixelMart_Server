import { z } from "zod";
import { objectIdString } from "../../utils/validation.js";

/**
 * Coupon preview: the client sends only the code and cart product ids.
 * Prices are always recomputed on the server from the database.
 */
export const validateCouponBody = z.object({
  code: z.string().trim().min(1, "Coupon code is required").max(50),
  items: z
    .array(
      z.object({
        productId: objectIdString,
        quantity: z.number().int().min(1).max(5).default(1),
      }),
    )
    .min(1, "Cart is empty"),
});
export type ValidateCouponBody = z.infer<typeof validateCouponBody>;
