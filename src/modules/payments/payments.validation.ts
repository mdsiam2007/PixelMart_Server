import { z } from "zod";

export const stripeVerifyQuery = z.object({
  session_id: z.string().min(5).max(255),
});

/** SSLCommerz callbacks arrive as application/x-www-form-urlencoded. */
export const sslcommerzCallbackBody = z
  .object({
    tran_id: z.string().max(100).optional(),
    val_id: z.string().max(255).optional(),
    status: z.string().max(50).optional(),
    amount: z.string().max(50).optional(),
    currency: z.string().max(10).optional(),
    bank_tran_id: z.string().max(100).optional(),
    card_type: z.string().max(100).optional(),
  })
  .passthrough();
