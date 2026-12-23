import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { idParam } from "../../utils/validation";
import * as controller from "./reviews.controller";
import { createReviewBody, myReviewsQuery, updateReviewBody } from "./reviews.validation";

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
