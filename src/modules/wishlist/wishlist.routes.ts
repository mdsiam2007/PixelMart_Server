import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { ok } from "../../utils/respond";
import * as service from "./wishlist.service";
import { wishlistBody, wishlistParam } from "./wishlist.validation";

export const wishlistRouter = Router();
wishlistRouter.use(verifyToken, verifyBuyer);
wishlistRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    ok(res, await service.getWishlist(req.user!.id));
  }),
);
wishlistRouter.post(
  "/",
  validate({ body: wishlistBody }),
  asyncHandler(async (req, res) => {
    ok(res, await service.addToWishlist(req.user!.id, req.body.productId), 201);
  }),
);
wishlistRouter.delete(
  "/:productId",
  validate({ params: wishlistParam }),
  asyncHandler(async (req, res) => {
    ok(res, await service.removeFromWishlist(req.user!.id, req.params.productId));
  }),
);
