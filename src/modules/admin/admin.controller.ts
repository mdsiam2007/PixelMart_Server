import type { Request, Response } from "express";
import { ok, pageMeta } from "../../utils/respond.js";
import * as service from "./admin.service.js";

type PageQuery = { page: number; limit: number };

export async function dashboard(_req: Request, res: Response): Promise<void> {
  ok(res, await service.adminDashboard());
}
export async function listUsers(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & { search?: string; role?: never; status?: string };
  const { items, total } = await service.listUsers(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function getUser(req: Request, res: Response): Promise<void> {
  ok(res, await service.getUser(req.params.id));
}
export async function updateUser(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateUser(req.user!.id, req.params.id, req.body));
}
export async function listSellers(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & { status: string };
  const { items, total } = await service.listSellerApplications(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function decideSeller(req: Request, res: Response): Promise<void> {
  ok(res, await service.decideSellerApplication(req.params.id, req.body));
}
export async function listVerifications(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & { status: string };
  const { items, total } = await service.listSellerVerifications(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function decideVerification(req: Request, res: Response): Promise<void> {
  ok(res, await service.decideSellerVerification(req.params.id, req.body));
}
export async function listProducts(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & { status?: string; search?: string };
  const { items, total } = await service.listAdminProducts(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function getProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.getAdminProduct(req.params.id));
}
export async function updateProductStatus(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateProductStatus(req.params.id, req.body));
}
export async function deleteProduct(req: Request, res: Response): Promise<void> {
  ok(res, await service.deleteAdminProduct(req.params.id));
}
export async function listOrders(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & {
    search?: string;
    paymentStatus?: string;
    orderStatus?: string;
  };
  const { items, total } = await service.listAdminOrders(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function getOrder(req: Request, res: Response): Promise<void> {
  ok(res, await service.getAdminOrder(req.params.id));
}
export async function listPayments(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & {
    search?: string;
    status?: string;
    gateway?: string;
  };
  const { items, total } = await service.listAdminPayments(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function listReviews(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as PageQuery & { search?: string };
  const { items, total } = await service.listAdminReviews(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}
export async function removeReview(req: Request, res: Response): Promise<void> {
  ok(res, await service.removeReview(req.params.id, req.body.moderationReason));
}
export async function listCoupons(_req: Request, res: Response): Promise<void> {
  ok(res, await service.adminListCoupons());
}
export async function createCoupon(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminCreateCoupon(req.body), 201);
}
export async function updateCoupon(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminUpdateCoupon(req.params.code, req.body));
}
export async function deleteCoupon(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminDeleteCoupon(req.params.code));
}
export async function listCategories(_req: Request, res: Response): Promise<void> {
  ok(res, await service.adminListCategories());
}
export async function createCategory(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminCreateCategory(req.body), 201);
}
export async function updateCategory(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminUpdateCategory(req.params.id, req.body));
}
export async function deleteCategory(req: Request, res: Response): Promise<void> {
  ok(res, await service.adminDeleteCategory(req.params.id));
}
