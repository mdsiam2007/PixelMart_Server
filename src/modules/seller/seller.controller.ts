import type { Request, Response } from "express";
import { ok, pageMeta } from "../../utils/respond.js";
import * as service from "./seller.service.js";

export async function apply(req: Request, res: Response): Promise<void> {
  ok(res, await service.applyAsSeller(req.user!.id, req.body), 201);
}
export async function application(req: Request, res: Response): Promise<void> {
  ok(res, await service.getApplication(req.user!.id));
}
export async function dashboard(req: Request, res: Response): Promise<void> {
  ok(res, await service.sellerDashboard(req.user!.id));
}
export async function createProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.createProduct(req.user!.id, req.body), 201);
}
export async function listProducts(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as { status?: string; search?: string; page: number; limit: number };
  const { items, total } = await service.listOwnProducts(req.user!.id, query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function getProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.getOwnProduct(req.user!.id, req.params.id));
}
export async function updateProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateProduct(req.user!.id, req.params.id, req.body));
}
export async function deleteProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.deleteProduct(req.user!.id, req.params.id, req.query.permanent === "true"));
}
export async function addUpdateNotice(req: Request, res: Response): Promise<void> {
  ok(res, await service.addUpdateNotice(req.user!.id, req.params.id, req.body), 201);
}
export async function sales(req: Request, res: Response): Promise<void> {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, total } = await service.sellerSales(req.user!.id, page, limit);
  ok(res, items, 200, pageMeta(total, page, limit));
}
export async function earnings(req: Request, res: Response): Promise<void> {
  ok(res, await service.sellerEarnings(req.user!.id));
}
export async function reviews(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as { productId?: string; rating?: number; page: number; limit: number };
  const { items, total } = await service.sellerReviews(req.user!.id, query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function updateProfile(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateSellerProfile(req.user!.id, req.body));
}
export async function verification(req: Request, res: Response): Promise<void> {
  ok(res, await service.submitVerification(req.user!.id, req.body.info), 201);
}
