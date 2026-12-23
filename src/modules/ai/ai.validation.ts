import { z } from "zod";

export const recommendBody = z.object({
  query: z.string().trim().min(3).max(500),
  limit: z.number().int().min(1).max(10).default(6),
});

/** AI description generator (seller product form). Unknown fields stripped. */
export const productDescriptionBody = z.object({
  name: z.string().trim().min(3).max(120),
  categoryName: z.string().trim().min(1).max(80).optional(),
  fileType: z.string().trim().min(1).max(40).optional(),
  keywords: z.string().trim().min(1).max(200).optional(),
  existingShortDescription: z.string().trim().min(1).max(300).optional(),
});

export const chatBody = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(20)
    .refine((messages) => messages.length > 0 && messages[messages.length - 1].role === "user", {
      message: "The last message must be from the user",
    }),
});
