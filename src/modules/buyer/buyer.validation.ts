import { z } from "zod";
import { paginationQuery } from "../../utils/validation.js";

export const buyerListQuery = z.object({ ...paginationQuery });

export const profileUpdateBody = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  profileImage: z.string().trim().url().max(1000).optional(),
  phone: z.string().trim().max(30).optional(),
  bio: z.string().trim().max(1000).optional(),
});
