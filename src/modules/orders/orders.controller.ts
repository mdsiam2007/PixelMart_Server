import type { Request, Response } from "express";
import { ok } from "../../utils/respond.js";
import * as service from "./orders.service.js";

export async function checkout(req: Request, res: Response): Promise<void> {
  ok(res, await service.checkout(req.user!, req.body), 201);
}
export async function getOrder(req: Request, res: Response): Promise<void> {
  ok(res, await service.getOwnOrder(req.user!, req.params.id));
}
export async function download(req: Request, res: Response): Promise<void> {
  ok(res, await service.secureDownload(req.user!.id, req.params.id));
}
