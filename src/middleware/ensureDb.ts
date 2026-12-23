import type { NextFunction, Request, Response } from "express";
import { ensureDb } from "../db/mongo.js";

/** API routes need MongoDB; fail fast with a clean 503 instead of hanging. */
export function requireDb(_req: Request, res: Response, next: NextFunction): void {
  ensureDb()
    .then(() => next())
    .catch(() => {
      res.status(503).json({ success: false, message: "Database is temporarily unavailable" });
    });
}
