import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth.js";
import { couponRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import * as controller from "./coupons.controller.js";
import { validateCouponBody } from "./coupons.validation.js";

export const couponsRouter = Router();

/**
 * POST /api/coupons/validate — preview a coupon's discount for the
 * checkout summary before payment. Does not consume the coupon; the
 * checkout endpoint re-validates when payment starts.
 */
couponsRouter.post(
  "/validate",
  verifyToken,
  verifyBuyer,
  couponRateLimit,
  validate({ body: validateCouponBody }),
  asyncHandler(controller.validateCoupon),
);
