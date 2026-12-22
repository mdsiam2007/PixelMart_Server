import { z } from "zod";

export const objectIdString = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid id format");

export const idParam = z.object({ id: objectIdString });

export const paginationQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
};

export const passwordSchema = z
  .string()
  .min(6, "Password must be at least 6 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter");
