import { Router } from "express";
import { validate } from "../../middleware/validate";
import { asyncHandler } from "../../utils/asyncHandler";
import { idParam } from "../../utils/validation";
import * as controller from "./products.controller";
import { compareQuery, productListQuery } from "./products.validation";

export const productsRouter = Router();

productsRouter.get("/", validate({ query: productListQuery }), asyncHandler(controller.listProducts));
productsRouter.get("/featured", asyncHandler(controller.getFeatured));
productsRouter.get("/trending", asyncHandler(controller.getTrending));
productsRouter.get("/recent", asyncHandler(controller.getRecent));
// Optional 2: compare up to 3 products. Declared before /:id.
productsRouter.get("/compare", validate({ query: compareQuery }), asyncHandler(controller.getCompare));
productsRouter.get("/:id", validate({ params: idParam }), asyncHandler(controller.getDetails));
