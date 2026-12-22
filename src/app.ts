import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth";
import { env } from "./config/env";
import { dbStatus } from "./db/mongo";
import { requireDb } from "./middleware/ensureDb";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { authRateLimit } from "./middleware/rateLimit";
import { adminRouter } from "./modules/admin/admin.routes";
import { aiRouter } from "./modules/ai/ai.routes";
import { buyerRouter } from "./modules/buyer/buyer.routes";
import { categoriesRouter } from "./modules/categories/categories.routes";
import {
  creatorsRouter,
  featuredReviewsRouter,
  sellersPublicRouter,
} from "./modules/creators/creators.routes";
import { downloadRouter, ordersRouter } from "./modules/orders/orders.routes";
import { stripeWebhook } from "./modules/payments/payments.controller";
import { paymentsRouter } from "./modules/payments/payments.routes";
import { productsRouter } from "./modules/products/products.routes";
import { reviewsRouter } from "./modules/reviews/reviews.routes";
import { sellerRouter } from "./modules/seller/seller.routes";
import { wishlistRouter } from "./modules/wishlist/wishlist.routes";
import { asyncHandler } from "./utils/asyncHandler";

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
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

  // Stripe webhook must see the raw body for signature verification, so it
  // is mounted before the JSON parser.
  app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    requireDb,
    asyncHandler(stripeWebhook),
  );

  // Better Auth handler (email/password + Google, sessions, JWT plugin).
  app.all("/api/auth/*", authRateLimit, requireDb, toNodeHandler(auth));

  app.use(express.json({ limit: "2mb" }));

  app.use("/api/products", requireDb, downloadRouter);
  app.use("/api/products", requireDb, productsRouter);
  app.use("/api/categories", requireDb, categoriesRouter);
  app.use("/api/creators", requireDb, creatorsRouter);
  app.use("/api/sellers", requireDb, sellersPublicRouter);
  app.use("/api/reviews", requireDb, featuredReviewsRouter);
  app.use("/api/reviews", requireDb, reviewsRouter);
  app.use("/api/wishlist", requireDb, wishlistRouter);
  app.use("/api/orders", requireDb, ordersRouter);
  app.use("/api/payments", requireDb, paymentsRouter);
  app.use("/api/buyer", requireDb, buyerRouter);
  app.use("/api/seller", requireDb, sellerRouter);
  app.use("/api/admin", requireDb, adminRouter);
  app.use("/api/ai", requireDb, aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
