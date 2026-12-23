import { createApp } from "./app.js";
import { env, missingProductionEnv } from "./config/env.js";
import { connectDb } from "./db/mongo.js";

async function start(): Promise<void> {
  const missing = missingProductionEnv();
  if (missing.length > 0) {
    console.error(`Missing required production env vars: ${missing.join(", ")}`);
  }
  // Connect in the background: the process must still answer /api/health
  // (with database: "disconnected") instead of crash-looping when MongoDB
  // is temporarily unreachable.
  void connectDb().catch((error) => {
    console.error("MongoDB connection failed:", error instanceof Error ? error.message : error);
  });

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`PixelMart server listening on port ${env.port} (${env.nodeEnv})`);
  });
}

void start();
