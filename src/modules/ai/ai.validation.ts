import { z } from "zod";

export const recommendBody = z.object({
  query: z.string().trim().min(3).max(500),
  limit: z.number().int().min(1).max(10).default(6),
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
