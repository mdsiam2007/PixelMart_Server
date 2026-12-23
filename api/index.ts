import { createApp } from "../src/app.js";

/**
 * Vercel serverless entry point.
 *
 * `vercel.json` rewrites every path to this function, and the Express app
 * keeps handling its own routing (`/`, `/api/health`, `/api/auth/*`, …)
 * exactly as it does under `src/server.ts` on a long-running host.
 * MongoDB connects lazily through the `requireDb` middleware and the
 * client/promise are cached at module scope, so warm invocations reuse
 * the same connection instead of reconnecting per request.
 */
const app = createApp();

export default app;
