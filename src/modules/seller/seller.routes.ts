import { Router } from "express";
import { verifyBuyer, verifySeller, verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { idParam } from "../../utils/validation.js";
import * as controller from "./seller.controller.js";
import {
  createProductBody,
  sellerApplyBody,
  sellerProductsQuery,
  sellerProfileBody,
  sellerReviewsQuery,
  sellerSalesQuery,
  updateNoticeBody,
  updateProductBody,
  verificationBody,
} from "./seller.validation.js";

export const sellerRouter = Router();

// Become a Seller: buyers apply; any signed-in user can check status.
sellerRouter.post(
  "/apply",
  verifyToken,
  verifyBuyer,
  validate({ body: sellerApplyBody }),
  asyncHandler(controller.apply),
);
sellerRouter.get("/application", verifyToken, asyncHandler(controller.application));

// Seller-only area.
sellerRouter.use(verifyToken, verifySeller);
sellerRouter.get("/dashboard", asyncHandler(controller.dashboard));
sellerRouter.post("/products", validate({ body: createProductBody }), asyncHandler(controller.createProduct));
sellerRouter.get("/products", validate({ query: sellerProductsQuery }), asyncHandler(controller.listProducts));
sellerRouter.get("/products/:id", validate({ params: idParam }), asyncHandler(controller.getProduct));
sellerRouter.patch(
  "/products/:id",
  validate({ params: idParam, body: updateProductBody }),
  asyncHandler(controller.updateProduct),
);
sellerRouter.delete("/products/:id", validate({ params: idParam }), asyncHandler(controller.deleteProduct));
sellerRouter.post(
  "/products/:id/update-notice",
  validate({ params: idParam, body: updateNoticeBody }),
  asyncHandler(controller.addUpdateNotice),
);
sellerRouter.get("/sales", validate({ query: sellerSalesQuery }), asyncHandler(controller.sales));
sellerRouter.get("/earnings", asyncHandler(controller.earnings));
sellerRouter.get("/reviews", validate({ query: sellerReviewsQuery }), asyncHandler(controller.reviews));
sellerRouter.patch("/profile", validate({ body: sellerProfileBody }), asyncHandler(controller.updateProfile));
sellerRouter.post("/verification", validate({ body: verificationBody }), asyncHandler(controller.verification));
