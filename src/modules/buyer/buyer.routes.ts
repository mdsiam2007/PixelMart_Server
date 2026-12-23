import { Router } from "express";
import { verifyBuyer, verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import * as controller from "./buyer.controller.js";
import { buyerListQuery, profileUpdateBody } from "./buyer.validation.js";

export const buyerRouter = Router();
buyerRouter.use(verifyToken, verifyBuyer);
buyerRouter.get("/dashboard", asyncHandler(controller.dashboard));
buyerRouter.get("/purchases", validate({ query: buyerListQuery }), asyncHandler(controller.purchases));
buyerRouter.get("/profile", asyncHandler(controller.profile));
buyerRouter.patch("/profile", validate({ body: profileUpdateBody }), asyncHandler(controller.updateProfile));
