import { z } from "zod";
import { objectIdString, paginationQuery } from "../../utils/validation.js";

export const createReviewBody = z.object({
  productId: objectIdString,
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(2000),
});

export const updateReviewBody = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  comment: z.string().trim().min(3).max(2000).optional(),
});

export const myReviewsQuery = z.object({ ...paginationQuery });
