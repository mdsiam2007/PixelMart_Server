# PixelMart — Digital Product Marketplace (Server)

Express.js + TypeScript + MongoDB backend for **PixelMart**, a multi-vendor
digital product marketplace where independent creators publish and sell
digital assets (website templates, UI kits, source code, graphics, e-books,
presentation templates) and buyers discover, purchase and securely download
them. Programming Hero Assignment 10 (web-14).

## Links

- **Live API**: https://pixelmart-server-six.vercel.app
- **Health Check**: https://pixelmart-server-six.vercel.app/api/health
- **Live Client**: https://pixelmart-psi.vercel.app
- **Client Repository**: https://github.com/mdsiam2007/PixelMart
- **Server Repository**: https://github.com/mdsiam2007/PixelMart_Server

## Key Features

- Modular Express + TypeScript (strict) architecture —
  `src/modules/<domain>/{routes,controller,service,validation}.ts`
- **Zod** validation on every route (`body`, `query`, `params`); unknown
  fields are stripped, so client-supplied `role`/`userId`/prices never pass
- **Better Auth** with MongoDB adapter: email/password + Google/GitHub social login,
  role-based access control (`buyer` / `seller` / `admin`)
- MongoDB **6 domain collections** (`users`, `categories`, `products`,
  `orders`, `payments`, `reviews`) with compound/text indexes created at
  startup and **Aggregation Pipelines** for every dashboard statistic
- Backend search, multi-filter (category, price range, rating, file type),
  sorting and pagination that work together (Challenges 1 & 2)
- **Two payment gateways**: Stripe (USD, primary) and SSLCommerz (BDT,
  backup) — both initiated and verified strictly on the backend, with an
  idempotent shared "order paid" transition (10% platform commission,
  90% seller net)
- AI-powered product recommendations through the backend (Groq with
  round-robin API key rotation and model/key failover, Gemini fallback)
- All 5 optional features: wishlist, product comparison (max 3), coupons,
  seller verification badge, product update notifications
- Security: `helmet`, strict CORS (`CLIENT_URL`, credentials), rate limiting
  on auth/AI/payment routes, blocked-user enforcement, sole-admin
  protection, private product files never exposed publicly

## Better Auth Verification Architecture (Challenge 4)

Authentication is handled by **Better Auth** mounted at `/api/auth/*` with
the **MongoDB adapter**. User records live in the domain `users` collection
(`modelName: "users"`, Better Auth's `image` field mapped to the domain
field `profileImage`), so accounts have a single source of truth. Better
Auth additionally manages its own `session`, `account` and `verification`
collections. `role` and `status` are Better Auth additional fields with
`input: false` and defaults `buyer` / `active`, so registration (email or
Google) can never grant Seller/Admin permissions. Passwords must be at
least 6 characters with at least one uppercase and one lowercase letter
(enforced in a Better Auth `before` hook). Email verification and
forgot-password are intentionally not implemented, per assignment rules.

Protected Express routes use reusable middleware
(`src/middleware/auth.ts`):

1. **`verifyToken`** — reads the Better Auth session from the cookie or an
   `Authorization: Bearer <session-token>` header (Better Auth `bearer`
   plugin; the `jwt` plugin also exposes `/api/auth/token` + JWKS for
   JWT-based verification) and verifies it with
   `auth.api.getSession({ headers })`. Missing/invalid/expired sessions get
   `401`. The **fresh user record is then loaded from MongoDB**, so role
   changes and blocking take effect immediately; blocked users get `403`
   on every protected request. Identity and role come only from the
   verified session + database — never from `req.body`.
2. **`verifyAdmin` / `verifySeller` / `verifyBuyer`** — check the verified
   user's role and return `403` when it does not match.
3. **Ownership checks** in services ensure sellers only manage their own
   products, buyers only see their own orders/reviews, and downloads
   require a verified `paid` order.

**Fast session checks (access/refresh split).** Better Auth provides the
access-token/refresh-token pattern without a custom token system:

- The long-lived **session cookie** (7-day expiry, refreshed when older
  than a day via `session.updateAge`) is the *refresh* credential, backed
  by the `session` collection in MongoDB.
- The signed **cookie cache** (`session.cookieCache`, `maxAge` 5 minutes)
  is the short-lived *access* credential: `GET /api/auth/get-session`
  answers from the signed `session_data` cookie with **no database
  lookup** while the cache is fresh, then falls back to the database
  session and re-issues the cache — the refresh step. This removes the
  per-request MongoDB session lookup that dominated session-check latency
  on serverless.
- The **`jwt` plugin** additionally exposes `GET /api/auth/token` (a
  short-lived signed JWT) plus a JWKS endpoint, so external services can
  verify access tokens statelessly; the `bearer` plugin accepts the
  session token as `Authorization: Bearer <token>`.
- Trade-off: role/block changes can take up to the 5-minute cache window
  to appear in `get-session` responses, but `verifyToken` always loads
  the fresh user record from MongoDB (a single `$or` query by id/email),
  so protected APIs enforce blocking and role changes immediately.

## API Overview

All responses use `{ success, data, meta? }`; errors use
`{ success: false, message }` (validation errors add an `errors` array).

| Area | Endpoints |
| --- | --- |
| Health | `GET /`, `GET /api/health` |
| Auth (Better Auth) | `ALL /api/auth/*` (sign-up, sign-in, Google, session, token) |
| Public catalog | `GET /api/products` (search/filter/sort/paginate), `/featured`, `/trending`, `/recent`, `/compare?ids=a,b,c`, `GET /api/products/:id`, `GET /api/categories`, `GET /api/creators/featured`, `GET /api/sellers/:id`, `GET /api/reviews/featured` |
| Buyer | `POST /api/orders/checkout`, `GET /api/orders/:id`, `GET /api/products/:id/download`, `POST/PATCH/DELETE /api/reviews`, `GET /api/reviews/mine`, `GET/POST/DELETE /api/wishlist`, `GET /api/buyer/dashboard`, `GET /api/buyer/purchases`, `GET/PATCH /api/buyer/profile` |
| Seller | `POST /api/seller/apply`, `GET /api/seller/application`, `GET /api/seller/dashboard`, `POST/GET/PATCH/DELETE /api/seller/products`, `POST /api/seller/products/:id/update-notice`, `GET /api/seller/sales`, `GET /api/seller/earnings`, `GET /api/seller/reviews`, `PATCH /api/seller/profile`, `POST /api/seller/verification` |
| Admin | `GET /api/admin/dashboard`, `GET/PATCH /api/admin/users`, `GET /api/admin/sellers`, `PATCH /api/admin/sellers/:id/application`, `GET /api/admin/sellers/verifications`, `PATCH /api/admin/sellers/:id/verification`, `GET/PATCH/DELETE /api/admin/products`, `GET /api/admin/orders`, `GET /api/admin/payments`, `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id/remove`, `GET/POST/PATCH/DELETE /api/admin/coupons`, `GET/POST/PATCH/DELETE /api/admin/categories` |
| Payments | `POST /api/payments/webhook` (Stripe, raw body), `GET /api/payments/stripe/verify?session_id=…`, `POST /api/payments/sslcommerz/success\|fail\|cancel\|ipn` |
| AI | `POST /api/ai/recommend` `{ query, limit? }`, `POST /api/ai/chat` `{ messages: [{ role, content }] }` (guest, rate-limited), `POST /api/ai/product-description` `{ name, categoryName?, fileType?, keywords? }` (seller only) |
| Uploads | `POST /api/uploads/image` `{ image (base64), name? }` — logged-in, ImgBB proxy |

Checkout accepts `{ items: [{ productId, quantity }], couponCode?, gateway }`
where `gateway` is `"stripe"` (default) or `"sslcommerz"`. Prices are always
computed from the database; coupons are validated on the backend (expiry,
usage limit, one use per buyer). Coupons are embedded in a platform
document inside the `categories` collection so the 6-collection design
stays unchanged.

## Payment Gateways

### Stripe (primary, USD)

1. Create a Stripe account and copy the **test** secret key
   (`sk_test_…`) into `STRIPE_SECRET_KEY`.
2. Register a webhook endpoint pointing to
   `<BETTER_AUTH_URL>/api/payments/webhook` listening to
   `checkout.session.completed`, and put its signing secret in
   `STRIPE_WEBHOOK_SECRET`. For local testing use the Stripe CLI:
   `stripe listen --forward-to localhost:5000/api/payments/webhook`.
3. Checkout creates a Stripe Checkout Session; the webhook signature is
   verified before the order is marked paid. The success page can also call
   `GET /api/payments/stripe/verify?session_id=…` to confirm payment
   before the webhook lands. Test card: `4242 4242 4242 4242`.

### SSLCommerz (backup, BDT) — credential-ready

The integration is complete; only credentials are needed:

1. Open a store at [sslcommerz.com](https://sslcommerz.com) (sandbox first).
2. Set `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWD` in the server
   environment. Keep `SSLCOMMERZ_IS_LIVE=false` for sandbox
   (`sandbox.sslcommerz.com`); set it to `true` for live
   (`securepay.sslcommerz.com`).
3. Success/fail/cancel/IPN URLs are sent automatically during session
   creation (`<BETTER_AUTH_URL>/api/payments/sslcommerz/…`), so the server
   must be publicly reachable for callbacks/IPN.
4. Product prices are USD; the BDT amount is converted with
   `USD_TO_BDT_RATE` (default `120`) and stored on the order
   (`gatewayAmount`/`gatewayCurrency`).
5. A callback/IPN alone is never trusted: the server validates
   `val_id` through SSLCommerz's validation API and only marks the order
   paid when status is `VALID`/`VALIDATED` and `tran_id` + amount match.

If a gateway's credentials are missing, choosing it at checkout returns a
clean `503` ("Stripe is not configured yet" / "SSLCommerz is not
configured yet") and the other gateway keeps working.

### Google & GitHub Social Login — credential-ready

Each provider activates only when both of its env vars are set; without
them, email/password login works normally. New social users always
receive the Buyer role.

**Google**

1. In Google Cloud Console create an OAuth 2.0 Client ID (Web application).
2. Add the authorized redirect URI
   `<BETTER_AUTH_URL>/api/auth/callback/google`
   (production: `https://pixelmart-server-six.vercel.app/api/auth/callback/google`).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**GitHub**

1. In GitHub Settings → Developer settings → OAuth Apps, create an app.
2. Set the authorization callback URL to
   `<BETTER_AUTH_URL>/api/auth/callback/github`
   (production: `https://pixelmart-server-six.vercel.app/api/auth/callback/github`).
3. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

## AI Recommendations

`POST /api/ai/recommend` sends the approved product catalog as context to
an AI provider through the backend and returns matched products with
reasons. Only product ids that exist in the catalog are returned.

**Groq is the primary provider.** Configure one or more keys with
`GROQ_API_KEYS` (comma-separated; a single `GROQ_API_KEY` also works).
Requests rotate **round-robin** across the keys — each request starts
from the next key in rotation, spreading load and rate limits — and a
key that fails with `429`/`401`/`403`/`5xx`/timeout fails over to the
next key. The default model is `openai/gpt-oss-120b` (`GROQ_MODEL`);
when every key fails on it, the fallback model `openai/gpt-oss-20b`
(`GROQ_FALLBACK_MODEL`, set empty to disable) is tried in the same key
order. (The older `llama-3.3-70b-versatile` / `llama-3.1-8b-instant`
models were shut down on Groq's free/developer tiers, so they are not
used.) The round-robin counter is module-level, so on serverless each
warm instance rotates independently rather than through one global
counter.

**Gemini is the last resort**: with `AI_API_KEY` set (optional
`AI_MODEL`, default `gemini-2.5-flash`), it is used when no Groq key is
configured or every Groq attempt fails. With no provider configured the
endpoint returns `503`; when every attempt fails it returns a friendly
`502` — never a fabricated result, and API keys never appear in
responses or logs.

## AI Chatbot

`POST /api/ai/chat` powers the PixelMart assistant (floating widget and
dedicated chat page on the client). Guests may chat — the endpoint is
rate-limited to 30 requests per 15 minutes per IP, and a logged-in
blocked account is refused. The client sends the recent history each
time (the server keeps no chat state):

```json
{ "messages": [{ "role": "user", "content": "Template ache?" }] }
```

Validation: at most 20 messages, each `content` at most 2000 characters,
roles only `user`/`assistant`, and the last message must be from the
user. The system prompt carries PixelMart's real details (buying,
selling, payments, downloads, key page paths) plus live context —
active categories and up to 20 approved products — so the assistant
suggests real products only and answers in the user's language
(English, Bangla, or Banglish). It uses the same Groq round-robin
provider and Gemini fallback as recommendations. Response:

```json
{
  "success": true,
  "data": {
    "reply": "…",
    "products": [
      { "id": "…", "name": "…", "price": 29, "rating": 4.8,
        "thumbnailUrl": "…", "categoryName": "Templates" }
    ],
    "provider": "groq",
    "model": "openai/gpt-oss-120b"
  }
}
```

Suggested product ids are verified against the live catalog (invented
ids are dropped, at most 4 products). No provider configured => `503`;
every attempt failed => friendly `502`.

## AI Description Generator

`POST /api/ai/product-description` powers the "Generate with AI" button
in the seller product form. Seller-only (`verifyToken` + `verifySeller`,
blocked accounts refused), rate-limited to 30 requests per 15 minutes.
The seller sends the product name plus optional category, file type and
keywords; the model returns a card-ready `shortDescription` (clamped to
300 characters server-side), a structured plain-text `fullDescription`
(intro, "What's inside", "Who it's for", "Requirements & licence") and
5-8 lowercase `tags`. The prompt forbids inventing file counts, sizes,
prices or ratings that were not given. Same Groq round-robin provider
and Gemini fallback as recommendations/chat; no provider => `503`,
every attempt failed or unusable output => friendly `502`.

## Image Uploads (ImgBB proxy)

`POST /api/uploads/image` accepts `{ image, name? }` where `image` is
base64 (with or without a `data:image/...;base64,` prefix) from any
logged-in, non-blocked user. The server forwards it to ImgBB using the
backend-only `IMGBB_API_KEY` — the key is never exposed to the frontend —
and returns `{ url, displayUrl, thumbUrl }` (never the delete URL).
Images are capped at about 2.5 MB (the client resizes before sending);
without a key the endpoint returns `503`, and ImgBB failures return a
friendly `502` without upstream details.

## Setup

1. Copy `.env.example` to `.env` and fill in your values
   (MongoDB URI, Better Auth secret/URL, client URL, gateway/AI keys).
2. Install and run:

   ```bash
   npm install
   npm run dev        # development (tsx watch)
   npm run build      # TypeScript build to dist/
   npm start          # production (node dist/server.js)
   npm run typecheck  # strict type checking
   npm test           # build + unit/smoke tests
   ```

3. Seed demo data (idempotent — safe to run repeatedly):

   ```bash
   npm run seed
   ```

   Seeds 6 categories, coupon `WELCOME10` (10% off), 14 approved products,
   paid orders/payments and 8 reviews so dashboards, trending and featured
   reviews are alive. Demo accounts are created **through Better Auth**, so
   they can really log in:

   | Role | Email | Password |
   | --- | --- | --- |
   | Admin | `ADMIN_EMAIL` (default `admin@pixelmart.com`) | `ADMIN_PASSWORD` (default `Admin123`) |
   | Seller | `seller1@pixelmart.com` … `seller3@pixelmart.com` | `Seller123` |
   | Buyer | `buyer1@pixelmart.com` … `buyer3@pixelmart.com` | `Buyer123` |

   Set your own `ADMIN_EMAIL` / `ADMIN_PASSWORD` before seeding production
   and use those credentials for the assignment submission.

The server starts and answers `GET /api/health` even if MongoDB is
temporarily unreachable (health reports `database: "disconnected"`); API
routes then return a clean `503` instead of hanging or crashing.

## Environment Variables

See `.env.example` for the full documented list: `PORT`, `NODE_ENV`,
`CLIENT_URL`, `MONGODB_URI`, `DB_NAME`, `BETTER_AUTH_SECRET`,
`BETTER_AUTH_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWD`, `SSLCOMMERZ_IS_LIVE`,
`USD_TO_BDT_RATE`, `GROQ_API_KEYS`, `GROQ_API_KEY`, `GROQ_MODEL`,
`GROQ_FALLBACK_MODEL`, `AI_API_KEY`, `AI_MODEL`, `IMGBB_API_KEY`,
`ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.

## Deployment (Vercel)

The API deploys to Vercel as a serverless function: the build command
compiles `src/` to `dist/` and plain-ESM `api/index.mjs` exports the
Express app from `createApp()`; `vercel.json` rewrites
every path to it, so all routes (`/`, `/api/health`, `/api/auth/*`, …)
behave exactly as they do under `npm start`. `vercel.json` pins
`"framework": null` (with explicit `buildCommand`/`outputDirectory`) so
Vercel does not apply its Express framework preset, whose own
TypeScript check rejects this codebase's module setup. MongoDB connects lazily
on the first API request and the client is cached at module scope for
warm invocations. Set the environment variables below in the Vercel
project (never commit a real `.env`), with `BETTER_AUTH_URL` set to
this deployment's public URL and `CLIENT_URL` to the deployed client
origin. On a long-running host, `npm run build && npm start` still
works unchanged.

## Tech Stack & Packages

- **Runtime**: Node.js ≥ 20, Express 4, TypeScript 5 (strict)
- **Database**: MongoDB official driver (`mongodb`)
- **Auth**: `better-auth` (MongoDB adapter, bearer + JWT plugins)
- **Validation**: `zod`
- **Payments**: `stripe`; SSLCommerz via its REST API (no SDK)
- **Security/HTTP**: `helmet`, `cors`, `express-rate-limit`, `dotenv`
- **Dev**: `tsx`, `@types/node`, `@types/express`, `@types/cors`
