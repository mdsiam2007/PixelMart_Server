import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok } from "../../utils/respond.js";
import { idParam } from "../../utils/validation.js";
import { featuredCreators, featuredReviews, sellerPublicProfile } from "../products/products.service.js";

export const creatorsRouter = Router();
creatorsRouter.get(
  "/featured",
  asyncHandler(async (_req, res) => {
    ok(res, await featuredCreators(8));
  }),
);

export const sellersPublicRouter = Router();
sellersPublicRouter.get(
  "/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    ok(res, await sellerPublicProfile(req.params.id));
  }),
);

export const featuredReviewsRouter = Router();
featuredReviewsRouter.get(
  "/featured",
  asyncHandler(async (_req, res) => {
    ok(res, await featuredReviews(8));
  }),
);
