import { Router } from "express";
import { optionalBlockedGuard } from "../../middleware/auth.js";
import { aiRateLimit, chatRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok } from "../../utils/respond.js";
import { chatWithAssistant } from "./ai.chat.js";
import { recommendProducts } from "./ai.service.js";
import { chatBody, recommendBody } from "./ai.validation.js";

export const aiRouter = Router();

aiRouter.post(
  "/recommend",
  aiRateLimit,
  validate({ body: recommendBody }),
  asyncHandler(async (req, res) => {
    ok(res, await recommendProducts(req.body.query, req.body.limit));
  }),
);

/**
 * PixelMart assistant chatbot. Guests may chat (strict per-IP rate limit);
 * a logged-in blocked account is refused. The client sends the recent
 * conversation history with each request — the server keeps no chat state.
 */
aiRouter.post(
  "/chat",
  chatRateLimit,
  optionalBlockedGuard,
  validate({ body: chatBody }),
  asyncHandler(async (req, res) => {
    ok(res, await chatWithAssistant(req.body.messages));
  }),
);
