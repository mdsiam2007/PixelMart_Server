import { Router } from "express";
import { aiRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok } from "../../utils/respond.js";
import { recommendProducts } from "./ai.service.js";
import { recommendBody } from "./ai.validation.js";

export const aiRouter = Router();

aiRouter.post(
  "/recommend",
  aiRateLimit,
  validate({ body: recommendBody }),
  asyncHandler(async (req, res) => {
    ok(res, await recommendProducts(req.body.query, req.body.limit));
  }),
);
