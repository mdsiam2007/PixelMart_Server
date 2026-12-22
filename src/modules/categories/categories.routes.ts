import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { ok } from "../../utils/respond";
import { listActiveCategories } from "./categories.service";

export const categoriesRouter = Router();

categoriesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    ok(res, await listActiveCategories());
  }),
);
