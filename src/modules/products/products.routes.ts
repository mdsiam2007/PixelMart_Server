import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { idParam } from "../../utils/validation.js";
import * as controller from "./products.controller.js";
import { compareQuery, productListQuery } from "./products.validation.js";

export const productsRouter = Router();

productsRouter.get("/", validate({ query: productListQuery }), asyncHandler(controller.listProducts));
productsRouter.get("/featured", asyncHandler(controller.getFeatured));
productsRouter.get("/trending", asyncHandler(controller.getTrending));
productsRouter.get("/recent", asyncHandler(controller.getRecent));
// Optional 2: compare up to 3 products. Declared before /:id.
productsRouter.get("/compare", validate({ query: compareQuery }), asyncHandler(controller.getCompare));
productsRouter.get("/:id", validate({ params: idParam }), asyncHandler(controller.getDetails));
