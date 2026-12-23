import type { Request, Response } from "express";
import { ok, pageMeta } from "../../utils/respond.js";
import * as service from "./reviews.service.js";

export async function create(req: Request, res: Response): Promise<void> {
  ok(res, await service.createReview(req.user!.id, req.body), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  ok(res, await service.updateReview(req.user!.id, req.params.id, req.body));
}
export async function remove(req: Request, res: Response): Promise<void> {
  ok(res, await service.deleteReview(req.user!.id, req.params.id));
}
export async function mine(req: Request, res: Response): Promise<void> {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, total } = await service.myReviews(req.user!.id, page, limit);
  ok(res, items, 200, pageMeta(total, page, limit));
}
