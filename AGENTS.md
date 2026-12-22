# PixelMart Server — Engineering & Security Rules (Muse AI)

You are building the **PixelMart** backend in Express.js with TypeScript using a clean **modular pattern** (`modules/<domain>/{routes,controller,service,validation}.ts`). Follow every rule below strictly before opening your PR to `main`.

## 1. Tech Stack & Updated Packages
- **Runtime & Framework**: Node.js, Express.js (latest stable), TypeScript (strict mode).
- **Database**: MongoDB official driver (or Mongoose) with **MongoDB Aggregation Pipelines** for all dashboard stats and charts, plus proper database indexes.
- **Authentication & RBAC**: **Better Auth** with **MongoDB Adapter** + JWT/session verification middleware (`verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`).
- **Validation**: **Zod** is mandatory on every route (`body`, `query`, `params`). Never trust unvalidated `req.body`, `req.query`, or `req.params`.
- **Payments**: Stripe (or SSLCommerz) initiated and verified strictly on the Express backend with webhook/gateway signature verification.
- **AI Recommendations**: Integrated strictly through the Express backend using environment variable API keys.
- **Security**: `helmet`, strict `cors` (`origin: process.env.CLIENT_URL, credentials: true`), `express-rate-limit` on auth, AI, and payment routes.

## 2. Non-Negotiable Security & Integrity Rules
- **Never Trust Client Identity**: Extract `userId` and `role` exclusively from the verified Better Auth session/JWT in `verifyToken`. Never trust `req.body.userId` or `req.body.role`.
- **Blocked User Enforcement**: `verifyToken` must check `user.status !== 'blocked'` on every protected request and return `403 Forbidden` if blocked.
- **Role Escalation Prevention**: Registration and profile updates must never allow setting `role` or `status`. New registrations (email/password or Google) always receive `buyer`.
- **Last Active Admin Protection**: Prevent demoting or blocking the sole remaining active `admin` account.
- **Private Product Files**: Never expose `fileStorageKey` or private download URLs in public product endpoints. Only serve downloads after verifying a `paid` order for that `buyerId` and `productId`.
- **No Manual Paid Override**: Admins must never be able to manually mark an unverified order as `paid`.
- **No Secrets in Repo**: Never commit `.env` or any API keys. Use `.env.example` for documentation.
- **No Email Verification / Forgot Password**: Per assignment rules, keep auth streamlined without email verification or password reset flows.

## 3. Git & Delivery Rules
- Work on feature branches and submit a clean Pull Request to `main`.
- Include **at least 12 meaningful commits** with descriptive messages on the server repository.
- Document in `README.md` how Better Auth authentication is verified by the Express backend (Challenge 4), along with installed npm packages.
- Ensure zero CORS, 404, or 504 errors in production and verify `npm run build` / typecheck passes before opening the PR.
