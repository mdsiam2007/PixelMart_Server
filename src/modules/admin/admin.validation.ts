import { z } from "zod";
import { paginationQuery } from "../../utils/validation.js";

export const adminUsersQuery = z.object({
  search: z.string().trim().max(200).optional(),
  role: z.enum(["buyer", "seller", "admin"]).optional(),
  status: z.enum(["active", "blocked"]).optional(),
  ...paginationQuery,
});

export const adminUserUpdateBody = z
  .object({
    role: z.enum(["buyer", "seller", "admin"]).optional(),
    status: z.enum(["active", "blocked"]).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, {
    message: "Nothing to update",
  });

export const sellerDecisionBody = z.object({
  decision: z.enum(["approved", "rejected"]),
  rejectionReason: z.string().trim().max(1000).optional(),
});

export const adminSellersQuery = z.object({
  status: z.enum(["pending", "approved", "rejected"]).default("pending"),
  ...paginationQuery,
});

export const adminProductsQuery = z.object({
  status: z.enum(["pending", "approved", "rejected", "archived"]).optional(),
  search: z.string().trim().max(200).optional(),
  ...paginationQuery,
});

export const productStatusBody = z
  .object({
    status: z.enum(["approved", "rejected", "archived", "pending"]),
    rejectionReason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.status !== "rejected" || Boolean(v.rejectionReason), {
    message: "A rejection reason is required when rejecting a product",
    path: ["rejectionReason"],
  });

export const adminOrdersQuery = z.object({
  search: z.string().trim().max(200).optional(),
  paymentStatus: z.enum(["pending", "paid", "failed", "cancelled"]).optional(),
  orderStatus: z.enum(["pending", "completed", "cancelled"]).optional(),
  ...paginationQuery,
});

export const adminPaymentsQuery = z.object({
  search: z.string().trim().max(200).optional(),
  status: z.enum(["pending", "paid", "failed", "cancelled"]).optional(),
  gateway: z.enum(["stripe", "sslcommerz"]).optional(),
  ...paginationQuery,
});

export const adminReviewsQuery = z.object({
  search: z.string().trim().max(200).optional(),
  ...paginationQuery,
});

export const reviewRemoveBody = z.object({
  moderationReason: z.string().trim().min(3).max(1000),
});

export const couponBody = z.object({
  code: z.string().trim().min(3).max(50).transform((v) => v.toUpperCase()),
  discountType: z.enum(["percent", "fixed"]),
  discountValue: z.number().positive().max(100000),
  minSubtotal: z.number().min(0).optional(),
  expiryDate: z.coerce.date(),
  usageLimit: z.number().int().min(1).max(100000),
  isActive: z.boolean().default(true),
});

export const couponUpdateBody = couponBody.partial().omit({ code: true });

export const couponParam = z.object({ code: z.string().trim().min(3).max(50) });

export const categoryBody = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().default(true),
});

export const categoryUpdateBody = categoryBody.partial();
