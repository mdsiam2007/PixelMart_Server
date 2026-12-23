import type { Response } from "express";

export interface PageMeta {
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
}

export function ok(res: Response, data: unknown, status = 200, meta?: PageMeta): void {
  res.status(status).json(meta ? { success: true, data, meta } : { success: true, data });
}

export function pageMeta(total: number, page: number, pageSize: number): PageMeta {
  return { total, page, totalPages: Math.max(1, Math.ceil(total / pageSize)), pageSize };
}
