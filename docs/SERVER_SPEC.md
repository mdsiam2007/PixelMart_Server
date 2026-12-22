# PixelMart Server Specification

See [AGENTS.md](../AGENTS.md) for engineering, Zod, security, and git rules.

## 1. Environment Variables
Copy `.env.example` to `.env` for local development:
- `PORT`, `NODE_ENV`, `CLIENT_URL`
- `MONGODB_URI`, `DB_NAME`
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `JWT_SECRET`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (or SSLCommerz credentials)
- `IMGBB_API_KEY` (if proxying image uploads)
- `AI_API_KEY` (for mandatory AI product recommendations)

## 2. Six-Collection MongoDB Design
Keep the mandatory **6 domain collections** unchanged (Optional features are embedded within existing collections):
1. **`users`**:
   - `_id`, `name`, `email`, `profileImage`, `phone`, `bio`, `role` (`buyer` | `seller` | `admin`, default `buyer`), `status` (`active` | `blocked`, default `active`)
   - `wishlist`: `ObjectId[]` *(Optional 1 — duplicate-free)*
   - `sellerApplication`: `{ status: 'none' | 'pending' | 'approved' | 'rejected', storeName, storeDescription, details, submittedAt, reviewedAt, rejectionReason }`
   - `sellerVerification`: `{ status: 'none' | 'pending' | 'approved' | 'rejected', info, verifiedBadge: boolean, submittedAt, reviewedAt }` *(Optional 4)*
   - `createdAt`, `updatedAt`
2. **`categories`**:
   - `_id`, `name`, `slug`, `description`, `isActive`, `createdAt`
   - *(Note: platform-level `coupons` array may be embedded in an existing admin/platform document in `users` or `categories` to satisfy Optional 3 without adding a 7th domain collection.)*
3. **`products`**:
   - `_id`, `sellerId`, `name`, `slug`, `categoryId`, `shortDescription`, `fullDescription`, `thumbnailUrl`, `previewImages[]`
   - `fileStorageKey` *(private! stripped from all public responses)*, `fileType`, `fileSize`
   - `regularPrice`, `discountPrice`, `tags[]`
   - `status`: `'pending' | 'approved' | 'rejected' | 'archived'`, `rejectionReason`
   - `totalSales`, `averageRating`, `reviewCount`
   - `updateNotices`: `[{ version, message, updatedAt }]` *(Optional 5)*
   - `createdAt`, `updatedAt`
4. **`orders`**:
   - `_id`, `buyerId`, `items`: `[{ productId, sellerId, title, unitPrice, quantity, grossAmount, platformCommission (10%), sellerNet (90%) }]`
   - `subtotal`, `couponCode`, `discountAmount`, `finalAmount`
   - `paymentStatus`: `'pending' | 'paid' | 'failed' | 'cancelled'`, `orderStatus`
   - `createdAt`, `updatedAt`
5. **`payments`**:
   - `_id`, `orderId`, `buyerId`, `transactionId`, `gateway`, `amount`, `currency`, `status`, `gatewayValidationData` *(sanitized, never store raw card/secret tokens)*, `validatedAt`, `createdAt`
6. **`reviews`**:
   - `_id`, `productId`, `buyerId`, `orderId`, `rating` (1–5), `comment`, `isRemoved` (boolean), `moderationReason`, `createdAt`, `updatedAt`

## 3. Database Indexes (Challenge 3)
Create indexes at startup / migration:
- `products`: compound index on `{ status: 1, categoryId: 1, regularPrice: 1, averageRating: -1, totalSales: -1, createdAt: -1 }`, `{ sellerId: 1, status: 1 }`, and text index on `{ name: 'text', shortDescription: 'text', fullDescription: 'text', tags: 'text' }`.
- `orders`: `{ buyerId: 1, createdAt: -1 }`, `{ 'items.sellerId': 1, paymentStatus: 1 }`, `{ paymentStatus: 1 }`.
- `payments`: `{ transactionId: 1 }` (unique), `{ orderId: 1 }`, `{ status: 1 }`.
- `reviews`: `{ productId: 1, buyerId: 1 }` (unique partial/compound to enforce 1 review per buyer per product).

## 4. Middleware & Auth Verification (Challenge 4)
- Mount Better Auth handler (e.g. `/api/auth/*`) using the MongoDB Adapter (email/password + Google OAuth).
- `verifyToken`: Reads session/JWT from Authorization header or Better Auth cookie/session, verifies signature/session via Better Auth or `JWT_SECRET`, fetches fresh user from `users`, rejects `401` if missing/invalid/expired and `403` if `user.status === 'blocked'`.
- `verifyAdmin`, `verifySeller`, `verifyBuyer`: Check `req.user.role` and return `403` if unauthorized.
- Resource ownership checks in controllers/services (e.g. Seller can only edit/delete own products; Buyer can only view own orders and edit own reviews).

## 5. Core API Modules & Zod Validation
Every endpoint validates `req.body`, `req.query`, and `req.params` with **Zod**:
- **Public Products (`/api/products`)**:
  - `GET /api/products` (Challenge 1 & 2): `search`, `category`, `minPrice`, `maxPrice`, `rating`, `fileType`, `sort` (`price_asc` | `price_desc` | `recent` | `best_selling`), `page`, `limit`. Returns `{ items, meta: { total, page, totalPages, pageSize } }`. Only `approved` products; never return `fileStorageKey`.
  - `GET /api/products/featured` (limit 6 approved), `GET /api/products/trending` (by `totalSales`), `GET /api/products/:id`, `GET /api/creators/featured`, `GET /api/reviews/featured` (at least 4).
- **Buyer (`/api/buyer`, `/api/orders`, `/api/payments`, `/api/reviews`)**:
  - `POST /api/orders/checkout`: Zod-validated cart items + optional `couponCode` (Optional 3: validate expiry, usage limit, single-use per buyer), compute subtotal/discount/finalAmount on server from DB prices (never trust client prices!), create `pending` order, initiate Stripe/SSLCommerz session.
  - `POST /api/payments/webhook` (and verification callback): Verify gateway signature, update `orders.paymentStatus = 'paid'`, insert `payments` record, increment `products.totalSales` atomically.
  - `GET /api/products/:id/download`: Verify `verifyToken` + paid order ownership, return signed/authorized download stream or temporary URL.
  - `POST/PATCH/DELETE /api/reviews`: Verify `paid` order ownership, block seller from reviewing own product, update `products.averageRating` & `reviewCount`.
  - `GET/POST/DELETE /api/wishlist` *(Optional 1)*, `GET /api/products/compare` *(Optional 2, max 3)*.
  - `GET /api/buyer/dashboard` (MongoDB aggregation), `GET /api/buyer/purchases` (includes product `updateNotices` for Optional 5), `PATCH /api/buyer/profile`.
- **Seller (`/api/seller`)**:
  - `POST /api/seller/apply` (Buyer applies), `GET /api/seller/application`.
  - `GET /api/seller/dashboard` (MongoDB aggregation: counts, total sales, earnings, avg rating, monthly sales/earnings chart, best sellers).
  - `POST/PATCH/DELETE /api/seller/products` (Zod-validated; key edits reset `status` to `pending`; cannot self-approve; supports adding `updateNotices` for Optional 5).
  - `GET /api/seller/sales`, `GET /api/seller/earnings` (10% commission, 90% net from verified paid orders).
  - `GET /api/seller/reviews` (read-only, filterable by product and rating).
  - `PATCH /api/seller/profile`, `POST /api/seller/verification` *(Optional 4)*.
- **Admin (`/api/admin`)**:
  - `GET /api/admin/dashboard` (MongoDB aggregation: users, sellers, buyers, products, pending approvals, orders, verified gross revenue, monthly trends, user registrations, category distribution).
  - `GET/PATCH /api/admin/users` (view, change role, block/unblock; protect sole active Admin).
  - `GET/PATCH /api/admin/sellers` (approve/reject applications -> auto-upgrade role to `seller`; approve/reject Seller Verification for Optional 4).
  - `GET/PATCH/DELETE /api/admin/products` (approve, reject with required `rejectionReason`, archive, delete).
  - `GET /api/admin/orders` (search by Order ID / Buyer Email, filter by status; no manual paid override).
  - `GET /api/admin/payments` (search by Transaction ID, filter by status; sanitized validation data).
  - `GET/PATCH /api/admin/reviews` (remove with required `moderationReason`).
  - `GET/POST/PATCH/DELETE /api/admin/coupons` *(Optional 3)*.
- **AI Recommendations (`/api/ai/recommend`)**:
  - `POST /api/ai/recommend`: Zod-validated query, fetches approved product catalog summary from MongoDB, calls AI provider via `process.env.AI_API_KEY`, returns matched product recommendations with graceful error handling (`502`/`503` user-friendly message on upstream failure).
