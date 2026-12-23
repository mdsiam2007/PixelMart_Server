import { z } from "zod";
import { paginationQuery } from "../../utils/validation.js";

export const productListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  category: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  rating: z.coerce.number().min(0).max(5).optional(),
  fileType: z.string().trim().max(50).optional(),
  sort: z.enum(["price_asc", "price_desc", "recent", "best_selling"]).default("recent"),
  ...paginationQuery,
});
export type ProductListQuery = z.infer<typeof productListQuery>;

export const compareQuery = z.object({
  ids: z
    .string()
    .transform((value) => value.split(",").map((v) => v.trim()).filter(Boolean))
    .refine((ids) => ids.length >= 1 && ids.length <= 3, "Compare between 1 and 3 products")
    .refine(
      (ids) => ids.every((id) => /^[a-fA-F0-9]{24}$/.test(id)),
      "Invalid product id format",
    ),
});
