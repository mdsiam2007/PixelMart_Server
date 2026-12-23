import { createApp } from "../dist/app.js";

/**
 * Vercel serverless entry point.
 *
 * Plain ESM on purpose: the build command (`npm run build`, tsc) compiles
 * `src/` to `dist/` first, and this file only re-exports the compiled
 * Express app. A TypeScript entry here would make @vercel/node type-check
 * the whole `src/` tree with its own tsconfig (ignoring esModuleInterop),
 * which breaks default imports of CommonJS packages such as helmet.
 *
 * `vercel.json` rewrites every path to this function, and the Express app
 * keeps handling its own routing (`/`, `/api/health`, `/api/auth/*`, …)
 * exactly as it does under `src/server.ts` on a long-running host.
 * MongoDB connects lazily through the `requireDb` middleware and the
 * client/promise are cached at module scope, so warm invocations reuse
 * the same connection instead of reconnecting per request.
 */
export default createApp();
