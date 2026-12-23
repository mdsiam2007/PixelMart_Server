import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError.js";

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ success: false, message: "Route not found" });
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof ApiError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
    return;
  }
  const bodyError = error as { type?: string; status?: number } | null;
  if (bodyError?.type === "entity.too.large" || bodyError?.status === 413) {
    res.status(413).json({
      success: false,
      message: "Image is too large — please choose a smaller image (max about 2.5 MB)",
    });
    return;
  }
  if (error instanceof SyntaxError && "body" in (error as unknown as Record<string, unknown>)) {
    res.status(400).json({ success: false, message: "Invalid JSON body" });
    return;
  }
  const message = error instanceof Error ? error.message : "Internal server error";
  if (/Database is unavailable|Database is not connected|MONGODB_URI/.test(message)) {
    res.status(503).json({ success: false, message: "Database is temporarily unavailable" });
    return;
  }
  console.error("Unhandled error:", error);
  res.status(500).json({ success: false, message: "Internal server error" });
}
