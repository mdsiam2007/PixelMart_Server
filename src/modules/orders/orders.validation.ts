import { z } from "zod";
import { objectIdString } from "../../utils/validation.js";

export const checkoutBody = z.object({
  items: z
    .array(
      z.object({
        productId: objectIdString,
        quantity: z.number().int().min(1).max(5).default(1),
      }),
    )
    .min(1, "Cart is empty"),
  couponCode: z.string().trim().max(50).optional(),
  gateway: z.enum(["stripe", "sslcommerz"]).default("stripe"),
});
export type CheckoutBody = z.infer<typeof checkoutBody>;
