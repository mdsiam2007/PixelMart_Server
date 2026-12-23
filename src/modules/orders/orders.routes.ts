import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth";
import { paymentRateLimit } from "../../middleware/rateLimit";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { idParam } from "../../utils/validation";
import * as controller from "./orders.controller";
import { checkoutBody } from "./orders.validation";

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
