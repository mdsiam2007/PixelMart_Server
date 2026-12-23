import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { idParam } from "../../utils/validation.js";
import * as controller from "./admin.controller.js";
import {
  adminOrdersQuery,
  adminPaymentsQuery,
  adminProductsQuery,
  adminReviewsQuery,
  adminSellersQuery,
  adminUserUpdateBody,
  adminUsersQuery,
  categoryBody,
  categoryUpdateBody,
  couponBody,
  couponParam,
  couponUpdateBody,
  productStatusBody,
  reviewRemoveBody,
  sellerDecisionBody,
} from "./admin.validation.js";

export const adminRouter = Router();
adminRouter.use(verifyToken, verifyAdmin);

adminRouter.get("/dashboard", asyncHandler(controller.dashboard));

adminRouter.get("/users", validate({ query: adminUsersQuery }), asyncHandler(controller.listUsers));
adminRouter.get("/users/:id", validate({ params: idParam }), asyncHandler(controller.getUser));
adminRouter.patch(
  "/users/:id",
  validate({ params: idParam, body: adminUserUpdateBody }),
  asyncHandler(controller.updateUser),
);

adminRouter.get("/sellers", validate({ query: adminSellersQuery }), asyncHandler(controller.listSellers));
adminRouter.patch(
  "/sellers/:id/application",
  validate({ params: idParam, body: sellerDecisionBody }),
  asyncHandler(controller.decideSeller),
);
adminRouter.get(
  "/sellers/verifications",
  validate({ query: adminSellersQuery }),
  asyncHandler(controller.listVerifications),
);
adminRouter.patch(
  "/sellers/:id/verification",
  validate({ params: idParam, body: sellerDecisionBody }),
  asyncHandler(controller.decideVerification),
);

adminRouter.get("/products", validate({ query: adminProductsQuery }), asyncHandler(controller.listProducts));
adminRouter.get("/products/:id", validate({ params: idParam }), asyncHandler(controller.getProduct));
adminRouter.patch(
  "/products/:id/status",
  validate({ params: idParam, body: productStatusBody }),
  asyncHandler(controller.updateProductStatus),
);
adminRouter.delete("/products/:id", validate({ params: idParam }), asyncHandler(controller.deleteProduct));

// Orders/payments are monitoring-only: there is deliberately no endpoint
// that lets an admin mark an unverified order as paid.
adminRouter.get("/orders", validate({ query: adminOrdersQuery }), asyncHandler(controller.listOrders));
adminRouter.get("/orders/:id", validate({ params: idParam }), asyncHandler(controller.getOrder));
adminRouter.get("/payments", validate({ query: adminPaymentsQuery }), asyncHandler(controller.listPayments));

adminRouter.get("/reviews", validate({ query: adminReviewsQuery }), asyncHandler(controller.listReviews));
adminRouter.patch(
  "/reviews/:id/remove",
  validate({ params: idParam, body: reviewRemoveBody }),
  asyncHandler(controller.removeReview),
);

adminRouter.get("/coupons", asyncHandler(controller.listCoupons));
adminRouter.post("/coupons", validate({ body: couponBody }), asyncHandler(controller.createCoupon));
adminRouter.patch(
  "/coupons/:code",
  validate({ params: couponParam, body: couponUpdateBody }),
  asyncHandler(controller.updateCoupon),
);
adminRouter.delete(
  "/coupons/:code",
  validate({ params: couponParam }),
  asyncHandler(controller.deleteCoupon),
);

adminRouter.get("/categories", asyncHandler(controller.listCategories));
adminRouter.post("/categories", validate({ body: categoryBody }), asyncHandler(controller.createCategory));
adminRouter.patch(
  "/categories/:id",
  validate({ params: idParam, body: categoryUpdateBody }),
  asyncHandler(controller.updateCategory),
);
adminRouter.delete("/categories/:id", validate({ params: idParam }), asyncHandler(controller.deleteCategory));
