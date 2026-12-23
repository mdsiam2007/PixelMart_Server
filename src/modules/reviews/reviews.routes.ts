import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { idParam } from "../../utils/validation.js";
import * as controller from "./reviews.controller.js";
import { createReviewBody, myReviewsQuery, updateReviewBody } from "./reviews.validation.js";

export const reviewsRouter = Router();
reviewsRouter.use(verifyToken, verifyBuyer);
reviewsRouter.post("/", validate({ body: createReviewBody }), asyncHandler(controller.create));
reviewsRouter.get("/mine", validate({ query: myReviewsQuery }), asyncHandler(controller.mine));
reviewsRouter.patch(
  "/:id",
  validate({ params: idParam, body: updateReviewBody }),
  asyncHandler(controller.update),
);
reviewsRouter.delete("/:id", validate({ params: idParam }), asyncHandler(controller.remove));
