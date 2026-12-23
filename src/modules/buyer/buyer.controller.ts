import type { Request, Response } from "express";
import { ok, pageMeta } from "../../utils/respond.js";
import * as service from "./buyer.service.js";

export async function dashboard(req: Request, res: Response): Promise<void> {
  ok(res, await service.buyerDashboard(req.user!.id));
}
export async function purchases(req: Request, res: Response): Promise<void> {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, total } = await service.buyerPurchases(req.user!.id, page, limit);
  ok(res, items, 200, pageMeta(total, page, limit));
}
export async function profile(req: Request, res: Response): Promise<void> {
  ok(res, await service.getProfile(req.user!.id));
}
export async function updateProfile(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateProfile(req.user!.id, req.body));
}
