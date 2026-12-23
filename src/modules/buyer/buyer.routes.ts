import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import * as controller from "./buyer.controller";
import { buyerListQuery, profileUpdateBody } from "./buyer.validation";

export const buyerRouter = Router();
buyerRouter.use(verifyToken, verifyBuyer);
buyerRouter.get("/dashboard", asyncHandler(controller.dashboard));
buyerRouter.get("/purchases", validate({ query: buyerListQuery }), asyncHandler(controller.purchases));
buyerRouter.get("/profile", asyncHandler(controller.profile));
buyerRouter.patch("/profile", validate({ body: profileUpdateBody }), asyncHandler(controller.updateProfile));
