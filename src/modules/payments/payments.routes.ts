import express, { Router } from "express";
import { verifyToken } from "../../middleware/auth.js";
import { paymentRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import * as controller from "./payments.controller.js";
import { sslcommerzCallbackBody, stripeVerifyQuery } from "./payments.validation.js";

export const paymentsRouter = Router();

// Stripe webhook needs the raw body for signature verification; it is
// mounted in app.ts before the JSON parser. This router covers the rest.
paymentsRouter.get(
  "/stripe/verify",
  verifyToken,
  paymentRateLimit,
  validate({ query: stripeVerifyQuery }),
  asyncHandler(controller.stripeVerify),
);

const formParser = express.urlencoded({ extended: false });
paymentsRouter.post(
  "/sslcommerz/success",
  formParser,
  paymentRateLimit,
  validate({ body: sslcommerzCallbackBody }),
  asyncHandler(controller.sslcommerzSuccess),
);
paymentsRouter.post(
  "/sslcommerz/fail",
  formParser,
  validate({ body: sslcommerzCallbackBody }),
  asyncHandler(controller.sslcommerzFail),
);
paymentsRouter.post(
  "/sslcommerz/cancel",
  formParser,
  validate({ body: sslcommerzCallbackBody }),
  asyncHandler(controller.sslcommerzCancel),
);
paymentsRouter.post(
  "/sslcommerz/ipn",
  formParser,
  validate({ body: sslcommerzCallbackBody }),
  asyncHandler(controller.sslcommerzIpn),
);
