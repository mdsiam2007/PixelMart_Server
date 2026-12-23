import type { Request, Response } from "express";
import { ok, pageMeta } from "../../utils/respond.js";
import * as service from "./products.service.js";
import type { ProductListQuery } from "./products.validation.js";

export async function listProducts(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as ProductListQuery;
  const { items, total } = await service.listPublicProducts(query);
  ok(res, items, 200, pageMeta(total, query.page, query.limit));
}

export async function getFeatured(_req: Request, res: Response): Promise<void> {
  ok(res, await service.featuredProducts(6));
}

export async function getTrending(_req: Request, res: Response): Promise<void> {
  ok(res, await service.trendingProducts(8));
}

export async function getRecent(_req: Request, res: Response): Promise<void> {
  ok(res, await service.recentlyAddedProducts(8));
}

export async function getCompare(req: Request, res: Response): Promise<void> {
  const { ids } = req.query as unknown as { ids: string[] };
  ok(res, await service.compareProducts(ids));
}

export async function getDetails(req: Request, res: Response): Promise<void> {
  ok(res, await service.productDetails(req.params.id));
}
