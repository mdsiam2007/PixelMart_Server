import type { Request, Response } from "express";
import { ok } from "../../utils/respond.js";
import { uploadImageToImgbb } from "./uploads.service.js";
import type { UploadImageBody } from "./uploads.validation.js";

export async function uploadImage(req: Request, res: Response): Promise<void> {
  const { image, name } = req.body as UploadImageBody;
  ok(res, await uploadImageToImgbb(image, name));
}
