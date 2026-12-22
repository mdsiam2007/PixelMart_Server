import { ObjectId } from "mongodb";
import { categories, orders, payments, products, reviews, users } from "../../db/collections";
import type { Role, UserDoc } from "../../types";
import { ApiError } from "../../utils/ApiError";
import { roundMoney } from "../../utils/pricing";
import { privateProduct, publicUser } from "../../utils/serialize";
import { escapeRegex, slugify } from "../../utils/slug";
import { PLATFORM_DOC_SLUG } from "../categories/categories.service";
import { listCoupons, saveCoupons } from "../coupons/coupons.service";
import { serializeOrder } from "../orders/orders.service";
import { refreshProductRating } from "../reviews/reviews.service";
import type { z } from "zod";
import type {
  adminUserUpdateBody,
  categoryBody,
  categoryUpdateBody,
  couponBody,
  couponUpdateBody,
  productStatusBody,
  sellerDecisionBody,
} from "./admin.validation";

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
