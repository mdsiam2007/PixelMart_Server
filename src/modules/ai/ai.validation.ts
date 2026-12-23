import { z } from "zod";

export const recommendBody = z.object({
  query: z.string().trim().min(3).max(500),
  limit: z.number().int().min(1).max(10).default(6),
});
