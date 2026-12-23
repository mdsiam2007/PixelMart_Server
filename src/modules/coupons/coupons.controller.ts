import type { Request, Response } from "express";
import { ok } from "../../utils/respond.js";
import * as service from "./coupons.service.js";

export async function validateCoupon(req: Request, res: Response): Promise<void> {
  ok(res, await service.validateCoupon(req.user!.id, req.body));
}
