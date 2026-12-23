import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth.js";
import { paymentRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { idParam } from "../../utils/validation.js";
import * as controller from "./orders.controller.js";
import { checkoutBody } from "./orders.validation.js";

export const ordersRouter = Router();
ordersRouter.post(
  "/checkout",
  verifyToken,
  verifyBuyer,
  paymentRateLimit,
  validate({ body: checkoutBody }),
  asyncHandler(controller.checkout),
);
ordersRouter.get(
  "/:id",
  verifyToken,
  validate({ params: idParam }),
  asyncHandler(controller.getOrder),
);

/** GET /api/products/:id/download — mounted under /api/products. */
export const downloadRouter = Router();
downloadRouter.get(
  "/:id/download",
  verifyToken,
  validate({ params: idParam }),
  asyncHandler(controller.download),
);
