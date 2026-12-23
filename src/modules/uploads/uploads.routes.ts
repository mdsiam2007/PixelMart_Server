import express, { Router } from "express";
import { verifyToken } from "../../middleware/auth.js";
import { uploadRateLimit } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { uploadImage } from "./uploads.controller.js";
import { uploadImageBody } from "./uploads.validation.js";

export const uploadsRouter = Router();

// Mounted before the global 2mb JSON parser (see app.ts) so this route can
// accept a larger base64 image body; the Zod schema caps the image itself.
// Any logged-in, non-blocked role may upload (profile, product images).
uploadsRouter.post(
  "/image",
  uploadRateLimit,
  express.json({ limit: "4mb" }),
  verifyToken,
  validate({ body: uploadImageBody }),
  asyncHandler(uploadImage),
);
