import { Router } from "express";
import { aiRateLimit } from "../../middleware/rateLimit";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { ok } from "../../utils/respond";
import { recommendProducts } from "./ai.service";
import { recommendBody } from "./ai.validation";

export const aiRouter = Router();

aiRouter.post(
  "/recommend",
  aiRateLimit,
  validate({ body: recommendBody }),
  asyncHandler(async (req, res) => {
    ok(res, await recommendProducts(req.body.query, req.body.limit));
  }),
);
