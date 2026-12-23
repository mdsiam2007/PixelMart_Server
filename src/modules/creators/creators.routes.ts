import { Router } from "express";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { ok } from "../../utils/respond";
import { idParam } from "../../utils/validation";
import { featuredCreators, featuredReviews, sellerPublicProfile } from "../products/products.service";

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
