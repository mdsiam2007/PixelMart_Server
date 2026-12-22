import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { dbStatus } from "./db/mongo";

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true,
    }),
  );

  app.get("/", (_req, res) => {
    res.json({ success: true, message: "PixelMart API is running", data: { status: "ok" } });
  });
  app.get("/api/health", (_req, res) => {
    res.json({
      success: true,
      data: { status: "ok", database: dbStatus(), timestamp: new Date().toISOString() },
    });
  });

  return app;
}
