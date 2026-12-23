import { ObjectId } from "mongodb";
import { categories, orders, payments, products, reviews, users } from "../../db/collections.js";
import type { Role, UserDoc } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";
import { roundMoney } from "../../utils/pricing.js";
import { privateProduct, publicUser } from "../../utils/serialize.js";
import { escapeRegex, slugify } from "../../utils/slug.js";
import { PLATFORM_DOC_SLUG } from "../categories/categories.service.js";
import { listCoupons, saveCoupons } from "../coupons/coupons.service.js";
import { serializeOrder } from "../orders/orders.service.js";
import { refreshProductRating } from "../reviews/reviews.service.js";
import type { z } from "zod";
import type {
  adminUserUpdateBody,
  categoryBody,
  categoryUpdateBody,
  couponBody,
  couponUpdateBody,
  productStatusBody,
  sellerDecisionBody,
} from "./admin.validation.js";

/* ---------------- Admin dashboard (aggregation) ---------------- */

export async function adminDashboard() {
  const [userStats, productStats, orderStats, monthly, registrations, categoryDistribution] =
    await Promise.all([
      users()
        .aggregate([
          {
            $group: {
              _id: null,
              totalUsers: { $sum: 1 },
              totalSellers: { $sum: { $cond: [{ $eq: ["$role", "seller"] }, 1, 0] } },
              totalBuyers: { $sum: { $cond: [{ $eq: ["$role", "buyer"] }, 1, 0] } },
              totalAdmins: { $sum: { $cond: [{ $eq: ["$role", "admin"] }, 1, 0] } },
            },
          },
        ])
        .toArray(),
      products()
        .aggregate([
          {
            $group: {
              _id: null,
              totalProducts: { $sum: 1 },
              pendingApprovals: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
              approvedProducts: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
            },
          },
        ])
        .toArray(),
      orders()
        .aggregate([
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
              grossRevenue: {
                $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$finalAmount", 0] },
              },
            },
          },
        ])
        .toArray(),
      orders()
        .aggregate([
          { $match: { paymentStatus: "paid" } },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              orders: { $sum: 1 },
              revenue: { $sum: "$finalAmount" },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      users()
        .aggregate([
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              registrations: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      products()
        .aggregate([
          { $match: { status: "approved" } },
          {
            $addFields: {
              categoryObjectId: {
                $convert: { input: "$categoryId", to: "objectId", onError: null, onNull: null },
              },
            },
          },
          { $lookup: { from: "categories", localField: "categoryObjectId", foreignField: "_id", as: "cats" } },
          {
            $group: {
              _id: { $ifNull: [{ $arrayElemAt: ["$cats.name", 0] }, "Uncategorized"] },
              products: { $sum: 1 },
              sales: { $sum: "$totalSales" },
            },
          },
          { $sort: { products: -1 } },
        ])
        .toArray(),
    ]);

  const u = userStats[0];
  const p = productStats[0];
  const o = orderStats[0];
  return {
    totalUsers: (u?.totalUsers as number | undefined) ?? 0,
    totalSellers: (u?.totalSellers as number | undefined) ?? 0,
    totalBuyers: (u?.totalBuyers as number | undefined) ?? 0,
    totalAdmins: (u?.totalAdmins as number | undefined) ?? 0,
    totalProducts: (p?.totalProducts as number | undefined) ?? 0,
    pendingApprovals: (p?.pendingApprovals as number | undefined) ?? 0,
    approvedProducts: (p?.approvedProducts as number | undefined) ?? 0,
    totalOrders: (o?.totalOrders as number | undefined) ?? 0,
    paidOrders: (o?.paidOrders as number | undefined) ?? 0,
    grossRevenue: roundMoney((o?.grossRevenue as number | undefined) ?? 0),
    monthlySales: monthly.map((m) => ({
      month: m._id,
      orders: m.orders,
      revenue: roundMoney(m.revenue as number),
    })),
    userRegistrations: registrations.map((r) => ({
      month: r._id,
      registrations: r.registrations,
    })),
    categoryDistribution: categoryDistribution.map((c) => ({
      category: c._id,
      products: c.products,
      sales: c.sales,
    })),
  };
}

/* ---------------- User management ---------------- */

export async function listUsers(query: {
  search?: string;
  role?: Role;
  status?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const [items, total] = await Promise.all([
    users()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    users().countDocuments(filter),
  ]);
  return { items: items.map(publicUser), total };
}

export async function getUser(id: string) {
  const user = await users().findOne({ _id: new ObjectId(id) });
  if (!user) throw new ApiError(404, "User not found");
  return publicUser(user);
}

async function assertNotSoleActiveAdmin(target: UserDoc): Promise<void> {
  if (target.role !== "admin" || target.status === "blocked") return;
  const activeAdmins = await users().countDocuments({
    role: "admin",
    status: { $ne: "blocked" },
  });
  if (activeAdmins <= 1) {
    throw new ApiError(409, "The only active admin account cannot be demoted or blocked");
  }
}

export async function updateUser(
  adminId: string,
  targetId: string,
  input: z.infer<typeof adminUserUpdateBody>,
) {
  const target = await users().findOne({ _id: new ObjectId(targetId) });
  if (!target) throw new ApiError(404, "User not found");
  const demoting = input.role !== undefined && input.role !== "admin" && target.role === "admin";
  const blocking = input.status === "blocked" && target.status !== "blocked";
  if (demoting || blocking) await assertNotSoleActiveAdmin(target);
  if (targetId === adminId && (demoting || blocking)) {
    throw new ApiError(409, "You cannot demote or block your own admin account");
  }
  await users().updateOne(
    { _id: target._id },
    { $set: { ...input, updatedAt: new Date() } },
  );
  return getUser(targetId);
}

/* ---------------- Seller applications & verification ---------------- */

export async function listSellerApplications(query: {
  status: string;
  page: number;
  limit: number;
}) {
  const filter = { "sellerApplication.status": query.status };
  const [items, total] = await Promise.all([
    users()
      .find(filter)
      .sort({ "sellerApplication.submittedAt": -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    users().countDocuments(filter),
  ]);
  return { items: items.map(publicUser), total };
}

export async function decideSellerApplication(
  targetId: string,
  input: z.infer<typeof sellerDecisionBody>,
) {
  const target = await users().findOne({ _id: new ObjectId(targetId) });
  if (!target) throw new ApiError(404, "User not found");
  if (target.sellerApplication?.status !== "pending") {
    throw new ApiError(409, "This seller application is not pending");
  }
  const now = new Date();
  const set: Record<string, unknown> = {
    "sellerApplication.status": input.decision,
    "sellerApplication.reviewedAt": now,
    "sellerApplication.rejectionReason":
      input.decision === "rejected" ? input.rejectionReason ?? null : null,
    updatedAt: now,
  };
  // Approval automatically upgrades the account from Buyer to Seller.
  if (input.decision === "approved") set.role = "seller";
  await users().updateOne({ _id: target._id }, { $set: set });
  return getUser(targetId);
}

export async function listSellerVerifications(query: {
  status: string;
  page: number;
  limit: number;
}) {
  const filter = { "sellerVerification.status": query.status };
  const [items, total] = await Promise.all([
    users()
      .find(filter)
      .sort({ "sellerVerification.submittedAt": -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    users().countDocuments(filter),
  ]);
  return { items: items.map(publicUser), total };
}

export async function decideSellerVerification(
  targetId: string,
  input: z.infer<typeof sellerDecisionBody>,
) {
  const target = await users().findOne({ _id: new ObjectId(targetId) });
  if (!target) throw new ApiError(404, "User not found");
  if (target.sellerVerification?.status !== "pending") {
    throw new ApiError(409, "This verification request is not pending");
  }
  const now = new Date();
  await users().updateOne(
    { _id: target._id },
    {
      $set: {
        "sellerVerification.status": input.decision,
        "sellerVerification.verifiedBadge": input.decision === "approved",
        "sellerVerification.reviewedAt": now,
        "sellerVerification.rejectionReason":
          input.decision === "rejected" ? input.rejectionReason ?? null : null,
        updatedAt: now,
      },
    },
  );
  return getUser(targetId);
}

/* ---------------- Product management ---------------- */

export async function listAdminProducts(query: {
  status?: string;
  search?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");
  const [items, total] = await Promise.all([
    products()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    products().countDocuments(filter),
  ]);
  const sellerIds = [...new Set(items.map((p) => p.sellerId))].filter((id) => ObjectId.isValid(id));
  const sellers = sellerIds.length
    ? await users()
        .find({ _id: { $in: sellerIds.map((id) => new ObjectId(id)) } })
        .project({ name: 1, email: 1 })
        .toArray()
    : [];
  const byId = new Map(sellers.map((s) => [String(s._id), s]));
  return {
    items: items.map((p) => ({
      ...privateProduct(p),
      sellerName: byId.get(p.sellerId)?.name ?? "Unknown seller",
      sellerEmail: byId.get(p.sellerId)?.email ?? "",
    })),
    total,
  };
}

export async function getAdminProduct(id: string) {
  const product = await products().findOne({ _id: new ObjectId(id) });
  if (!product) throw new ApiError(404, "Product not found");
  return privateProduct(product);
}

export async function updateProductStatus(
  id: string,
  input: z.infer<typeof productStatusBody>,
) {
  const product = await products().findOne({ _id: new ObjectId(id) });
  if (!product) throw new ApiError(404, "Product not found");
  await products().updateOne(
    { _id: product._id },
    {
      $set: {
        status: input.status,
        rejectionReason: input.status === "rejected" ? input.rejectionReason : null,
        updatedAt: new Date(),
      },
    },
  );
  return getAdminProduct(id);
}

export async function deleteAdminProduct(id: string) {
  const result = await products().deleteOne({ _id: new ObjectId(id) });
  if (result.deletedCount === 0) throw new ApiError(404, "Product not found");
  return { deleted: true };
}

/* ---------------- Orders & payments (read-only monitoring) ---------------- */

export async function listAdminOrders(query: {
  search?: string;
  paymentStatus?: string;
  orderStatus?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.orderStatus) filter.orderStatus = query.orderStatus;
  if (query.search) {
    const or: Record<string, unknown>[] = [];
    if (ObjectId.isValid(query.search)) or.push({ _id: new ObjectId(query.search) });
    const buyers = await users()
      .find({ email: new RegExp(escapeRegex(query.search), "i") })
      .project({ _id: 1 })
      .toArray();
    or.push({ buyerId: { $in: buyers.map((b) => String(b._id)) } });
    filter.$or = or;
  }
  const [items, total] = await Promise.all([
    orders()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    orders().countDocuments(filter),
  ]);
  const buyerIds = [...new Set(items.map((o) => o.buyerId))].filter((id) => ObjectId.isValid(id));
  const buyers = buyerIds.length
    ? await users()
        .find({ _id: { $in: buyerIds.map((id) => new ObjectId(id)) } })
        .project({ name: 1, email: 1 })
        .toArray()
    : [];
  const byId = new Map(buyers.map((b) => [String(b._id), b]));
  return {
    items: items.map((o) => ({
      ...serializeOrder(o),
      buyerName: byId.get(o.buyerId)?.name ?? "Unknown buyer",
      buyerEmail: byId.get(o.buyerId)?.email ?? "",
    })),
    total,
  };
}

export async function getAdminOrder(id: string) {
  const order = await orders().findOne({ _id: new ObjectId(id) });
  if (!order) throw new ApiError(404, "Order not found");
  const buyer = ObjectId.isValid(order.buyerId)
    ? await users().findOne({ _id: new ObjectId(order.buyerId) })
    : null;
  const payment = await payments().findOne({ orderId: id });
  return {
    ...serializeOrder(order),
    buyerName: buyer?.name ?? "Unknown buyer",
    buyerEmail: buyer?.email ?? "",
    payment: payment
      ? { ...payment, _id: String(payment._id), id: String(payment._id) }
      : null,
  };
}

export async function listAdminPayments(query: {
  search?: string;
  status?: string;
  gateway?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.gateway) filter.gateway = query.gateway;
  if (query.search) {
    filter.transactionId = new RegExp(escapeRegex(query.search), "i");
  }
  const [items, total] = await Promise.all([
    payments()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    payments().countDocuments(filter),
  ]);
  return {
    // gatewayValidationData is stored sanitized (ids/status only, no secrets).
    items: items.map((p) => ({ ...p, _id: String(p._id), id: String(p._id) })),
    total,
  };
}

/* ---------------- Review moderation ---------------- */

export async function listAdminReviews(query: {
  search?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = {};
  if (query.search) filter.comment = new RegExp(escapeRegex(query.search), "i");
  const [items, total] = await Promise.all([
    reviews()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviews().countDocuments(filter),
  ]);
  const productIds = [...new Set(items.map((r) => r.productId))].filter((id) => ObjectId.isValid(id));
  const buyerIds = [...new Set(items.map((r) => r.buyerId))].filter((id) => ObjectId.isValid(id));
  const [productDocs, buyerDocs] = await Promise.all([
    productIds.length
      ? products().find({ _id: { $in: productIds.map((id) => new ObjectId(id)) } }).project({ name: 1 }).toArray()
      : [],
    buyerIds.length
      ? users().find({ _id: { $in: buyerIds.map((id) => new ObjectId(id)) } }).project({ name: 1, email: 1 }).toArray()
      : [],
  ]);
  const productById = new Map(productDocs.map((p) => [String(p._id), p.name]));
  const buyerById = new Map(buyerDocs.map((b) => [String(b._id), b]));
  return {
    items: items.map((r) => ({
      ...r,
      _id: String(r._id),
      id: String(r._id),
      productName: productById.get(r.productId) ?? "Digital product",
      reviewerName: buyerById.get(r.buyerId)?.name ?? "Verified buyer",
      reviewerEmail: buyerById.get(r.buyerId)?.email ?? "",
    })),
    total,
  };
}

export async function removeReview(id: string, moderationReason: string) {
  const review = await reviews().findOne({ _id: new ObjectId(id) });
  if (!review) throw new ApiError(404, "Review not found");
  await reviews().updateOne(
    { _id: review._id },
    { $set: { isRemoved: true, moderationReason, updatedAt: new Date() } },
  );
  await refreshProductRating(review.productId);
  return { removed: true };
}

/* ---------------- Coupons (Optional 3, embedded) ---------------- */

export async function adminListCoupons() {
  return listCoupons();
}

export async function adminCreateCoupon(input: z.infer<typeof couponBody>) {
  if (input.discountType === "percent" && input.discountValue > 100) {
    throw new ApiError(400, "Percent discount cannot exceed 100");
  }
  const coupons = await listCoupons();
  if (coupons.some((c) => c.code === input.code)) {
    throw new ApiError(409, "A coupon with this code already exists");
  }
  const now = new Date();
  const coupon = {
    ...input,
    usedCount: 0,
    usedBy: [] as string[],
    createdAt: now,
    updatedAt: now,
  };
  coupons.push(coupon);
  await saveCoupons(coupons);
  return coupon;
}

export async function adminUpdateCoupon(
  code: string,
  input: z.infer<typeof couponUpdateBody>,
) {
  const coupons = await listCoupons();
  const coupon = coupons.find((c) => c.code === code.toUpperCase());
  if (!coupon) throw new ApiError(404, "Coupon not found");
  Object.assign(coupon, input, { updatedAt: new Date() });
  await saveCoupons(coupons);
  return coupon;
}

export async function adminDeleteCoupon(code: string) {
  const coupons = await listCoupons();
  const next = coupons.filter((c) => c.code !== code.toUpperCase());
  if (next.length === coupons.length) throw new ApiError(404, "Coupon not found");
  await saveCoupons(next);
  return { deleted: true };
}

/* ---------------- Categories ---------------- */

export async function adminListCategories() {
  const docs = await categories()
    .find({ slug: { $ne: PLATFORM_DOC_SLUG } })
    .sort({ name: 1 })
    .toArray();
  return docs.map((c) => ({ ...c, _id: String(c._id), id: String(c._id), coupons: undefined }));
}

export async function adminCreateCategory(input: z.infer<typeof categoryBody>) {
  const slug = slugify(input.name);
  const existing = await categories().findOne({ slug });
  if (existing) throw new ApiError(409, "A category with this name already exists");
  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    name: input.name,
    slug,
    description: input.description ?? "",
    isActive: input.isActive,
    createdAt: now,
    updatedAt: now,
  };
  await categories().insertOne(doc);
  return { ...doc, _id: String(doc._id), id: String(doc._id) };
}

export async function adminUpdateCategory(
  id: string,
  input: z.infer<typeof categoryUpdateBody>,
) {
  const existing = await categories().findOne({ _id: new ObjectId(id) });
  if (!existing || existing.slug === PLATFORM_DOC_SLUG) {
    throw new ApiError(404, "Category not found");
  }
  const set: Record<string, unknown> = { ...input, updatedAt: new Date() };
  if (input.name) set.slug = slugify(input.name);
  await categories().updateOne({ _id: existing._id }, { $set: set });
  const updated = await categories().findOne({ _id: existing._id });
  return { ...updated, _id: String(updated!._id), id: String(updated!._id), coupons: undefined };
}

export async function adminDeleteCategory(id: string) {
  const inUse = await products().countDocuments({ categoryId: id });
  if (inUse > 0) {
    throw new ApiError(409, "Category is used by products; deactivate it instead");
  }
  const result = await categories().deleteOne({
    _id: new ObjectId(id),
    slug: { $ne: PLATFORM_DOC_SLUG },
  });
  if (result.deletedCount === 0) throw new ApiError(404, "Category not found");
  return { deleted: true };
}
