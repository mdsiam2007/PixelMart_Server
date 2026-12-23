import { ObjectId } from "mongodb";
import { categories, orders, products, reviews, users } from "../../db/collections.js";
import type { ProductDoc } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";
import { roundMoney } from "../../utils/pricing.js";
import { privateProduct, publicUser } from "../../utils/serialize.js";
import { escapeRegex, slugify } from "../../utils/slug.js";
import { PLATFORM_DOC_SLUG } from "../categories/categories.service.js";
import type { z } from "zod";
import type {
  createProductBody,
  sellerApplyBody,
  sellerProfileBody,
  updateNoticeBody,
  updateProductBody,
} from "./seller.validation.js";

function userObjectId(userId: string): ObjectId {
  if (!ObjectId.isValid(userId)) throw new ApiError(401, "Invalid user session");
  return new ObjectId(userId);
}

/* ---------------- Seller application ---------------- */

export async function applyAsSeller(
  userId: string,
  input: z.infer<typeof sellerApplyBody>,
) {
  const user = await users().findOne({ _id: userObjectId(userId) });
  if (!user) throw new ApiError(404, "User not found");
  if (user.sellerApplication?.status === "pending") {
    throw new ApiError(409, "Your seller application is already pending review");
  }
  const now = new Date();
  await users().updateOne(
    { _id: user._id },
    {
      $set: {
        sellerApplication: {
          status: "pending",
          storeName: input.storeName,
          storeDescription: input.storeDescription,
          details: input.details,
          submittedAt: now,
        },
        updatedAt: now,
      },
    },
  );
  return getApplication(userId);
}

export async function getApplication(userId: string) {
  const user = await users().findOne({ _id: userObjectId(userId) });
  if (!user) throw new ApiError(404, "User not found");
  return {
    role: user.role ?? "buyer",
    sellerApplication: user.sellerApplication ?? { status: "none" },
    sellerVerification: user.sellerVerification ?? { status: "none", verifiedBadge: false },
  };
}

/* ---------------- Seller products ---------------- */

async function assertCategory(categoryId: string): Promise<void> {
  const category = await categories().findOne({
    _id: new ObjectId(categoryId),
    isActive: true,
    slug: { $ne: PLATFORM_DOC_SLUG },
  });
  if (!category) throw new ApiError(400, "Selected category is not available");
}

export async function createProduct(
  sellerId: string,
  input: z.infer<typeof createProductBody>,
) {
  await assertCategory(input.categoryId);
  const now = new Date();
  const doc: ProductDoc = {
    _id: new ObjectId(),
    sellerId,
    name: input.name,
    slug: `${slugify(input.name)}-${new ObjectId().toHexString().slice(-6)}`,
    categoryId: input.categoryId,
    shortDescription: input.shortDescription,
    fullDescription: input.fullDescription,
    thumbnailUrl: input.thumbnailUrl,
    previewImages: input.previewImages,
    fileStorageKey: input.fileStorageKey,
    fileType: input.fileType,
    fileSize: input.fileSize,
    regularPrice: input.regularPrice,
    discountPrice: input.discountPrice ?? null,
    tags: input.tags,
    status: "pending",
    rejectionReason: null,
    totalSales: 0,
    averageRating: 0,
    reviewCount: 0,
    updateNotices: [],
    createdAt: now,
    updatedAt: now,
  };
  await products().insertOne(doc);
  return privateProduct(doc);
}

export async function listOwnProducts(
  sellerId: string,
  query: { status?: string; search?: string; page: number; limit: number },
) {
  const filter: Record<string, unknown> = { sellerId };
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
  return { items: items.map(privateProduct), total };
}

async function ownProduct(sellerId: string, productId: string): Promise<ProductDoc> {
  const product = await products().findOne({ _id: new ObjectId(productId) });
  if (!product) throw new ApiError(404, "Product not found");
  if (product.sellerId !== sellerId) {
    throw new ApiError(403, "You can only manage your own products");
  }
  return product;
}

export async function getOwnProduct(sellerId: string, productId: string) {
  return privateProduct(await ownProduct(sellerId, productId));
}

const KEY_FIELDS = [
  "name",
  "categoryId",
  "shortDescription",
  "fullDescription",
  "thumbnailUrl",
  "previewImages",
  "fileStorageKey",
  "regularPrice",
  "discountPrice",
  "fileType",
  "fileSize",
] as const;

export async function updateProduct(
  sellerId: string,
  productId: string,
  input: z.infer<typeof updateProductBody>,
) {
  const product = await ownProduct(sellerId, productId);
  if (input.categoryId) await assertCategory(input.categoryId);
  const regular = input.regularPrice ?? product.regularPrice;
  const discount = input.discountPrice !== undefined ? input.discountPrice : product.discountPrice;
  if (discount != null && discount >= regular) {
    throw new ApiError(400, "Discount price must be lower than regular price");
  }
  const touchesKeyField = KEY_FIELDS.some((field) => input[field] !== undefined);
  const update: Record<string, unknown> = { ...input, updatedAt: new Date() };
  if (input.name) update.slug = `${slugify(input.name)}-${productId.slice(-6)}`;
  // Important edits go back to Pending for admin re-approval; sellers can
  // never approve their own products (status is not an accepted field).
  if (touchesKeyField && product.status !== "archived") {
    update.status = "pending";
    update.rejectionReason = null;
  }
  await products().updateOne({ _id: product._id }, { $set: update });
  return getOwnProduct(sellerId, productId);
}

export async function deleteProduct(sellerId: string, productId: string, permanent: boolean) {
  const product = await ownProduct(sellerId, productId);
  if (permanent) {
    const sold = await orders().countDocuments({
      paymentStatus: "paid",
      "items.productId": productId,
    });
    if (sold > 0) {
      throw new ApiError(409, "Products with sales can only be archived, not deleted");
    }
    await products().deleteOne({ _id: product._id });
    return { deleted: true };
  }
  await products().updateOne(
    { _id: product._id },
    { $set: { status: "archived", updatedAt: new Date() } },
  );
  return getOwnProduct(sellerId, productId);
}

/** Optional 5: buyers of this product see the notice in their purchases. */
export async function addUpdateNotice(
  sellerId: string,
  productId: string,
  input: z.infer<typeof updateNoticeBody>,
) {
  const product = await ownProduct(sellerId, productId);
  await products().updateOne(
    { _id: product._id },
    {
      $push: {
        updateNotices: { version: input.version, message: input.message, updatedAt: new Date() },
      },
      $set: { updatedAt: new Date() },
    },
  );
  return getOwnProduct(sellerId, productId);
}

/* ---------------- Seller dashboard, sales, earnings ---------------- */

export async function sellerDashboard(sellerId: string) {
  const [productStats, salesStats, monthly, bestSellerRows] = await Promise.all([
    products()
      .aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            approvedProducts: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
            pendingProducts: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
            rejectedProducts: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
            averageRating: { $avg: { $cond: [{ $gt: ["$reviewCount", 0] }, "$averageRating", null] } },
          },
        },
      ])
      .toArray(),
    orders()
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: null,
            totalSales: { $sum: "$items.quantity" },
            grossSales: { $sum: "$items.grossAmount" },
            platformCommission: { $sum: "$items.platformCommission" },
            netEarnings: { $sum: "$items.sellerNet" },
          },
        },
      ])
      .toArray(),
    orders()
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            sales: { $sum: "$items.quantity" },
            gross: { $sum: "$items.grossAmount" },
            earnings: { $sum: "$items.sellerNet" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    // Best sellers come from verified paid orders, so the unit count and
    // the money shown next to it always describe the same real sales.
    orders()
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: "$items.productId",
            sales: { $sum: "$items.quantity" },
            grossSales: { $sum: "$items.grossAmount" },
            earnings: { $sum: "$items.sellerNet" },
          },
        },
        { $sort: { sales: -1, grossSales: -1 } },
        { $limit: 5 },
      ])
      .toArray(),
  ]);

  const bestSellerProducts = await products()
    .find({
      _id: {
        $in: bestSellerRows
          .map((row) => String(row._id))
          .filter((id) => ObjectId.isValid(id))
          .map((id) => new ObjectId(id)),
      },
    })
    .project({ name: 1, thumbnailUrl: 1, averageRating: 1, regularPrice: 1, discountPrice: 1 })
    .toArray();
  const productById = new Map(bestSellerProducts.map((product) => [String(product._id), product]));
  const bestSellingProducts = bestSellerRows.flatMap((row) => {
    const product = productById.get(String(row._id));
    if (!product) return [];
    return [
      {
        ...product,
        _id: String(product._id),
        id: String(product._id),
        totalSales: row.sales as number,
        grossSales: roundMoney(row.grossSales as number),
        earnings: roundMoney(row.earnings as number),
      },
    ];
  });

  const p = productStats[0];
  const s = salesStats[0];
  return {
    totalProducts: (p?.totalProducts as number | undefined) ?? 0,
    approvedProducts: (p?.approvedProducts as number | undefined) ?? 0,
    pendingProducts: (p?.pendingProducts as number | undefined) ?? 0,
    rejectedProducts: (p?.rejectedProducts as number | undefined) ?? 0,
    averageRating: roundMoney((p?.averageRating as number | undefined) ?? 0),
    totalSales: (s?.totalSales as number | undefined) ?? 0,
    grossSales: roundMoney((s?.grossSales as number | undefined) ?? 0),
    platformCommission: roundMoney((s?.platformCommission as number | undefined) ?? 0),
    estimatedEarnings: roundMoney((s?.netEarnings as number | undefined) ?? 0),
    monthlySales: monthly.map((m) => ({
      month: m._id,
      sales: m.sales,
      gross: roundMoney(m.gross as number),
      earnings: roundMoney(m.earnings as number),
    })),
    bestSellingProducts,
  };
}

export async function sellerSales(sellerId: string, page: number, limit: number) {
  const pipeline = [
    { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
    { $unwind: "$items" },
    { $match: { "items.sellerId": sellerId } },
    { $sort: { createdAt: -1 } },
  ];
  const [result] = await orders()
    .aggregate([
      ...pipeline,
      {
        $facet: {
          items: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                orderId: { $toString: "$_id" },
                productId: "$items.productId",
                product: "$items.title",
                purchaseDate: "$createdAt",
                quantity: "$items.quantity",
                grossSale: "$items.grossAmount",
                commission: "$items.platformCommission",
                netEarnings: "$items.sellerNet",
                gateway: 1,
              },
            },
          ],
          total: [{ $count: "count" }],
        },
      },
    ])
    .toArray();
  return {
    items: (result?.items ?? []) as Record<string, unknown>[],
    total: (result?.total?.[0]?.count as number | undefined) ?? 0,
  };
}

export async function sellerEarnings(sellerId: string) {
  const [summary, history] = await Promise.all([
    orders()
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: null,
            grossSales: { $sum: "$items.grossAmount" },
            platformCommission: { $sum: "$items.platformCommission" },
            netEarnings: { $sum: "$items.sellerNet" },
            orders: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    orders()
      .aggregate([
        { $match: { paymentStatus: "paid", "items.sellerId": sellerId } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            gross: { $sum: "$items.grossAmount" },
            commission: { $sum: "$items.platformCommission" },
            net: { $sum: "$items.sellerNet" },
          },
        },
        { $sort: { _id: -1 } },
      ])
      .toArray(),
  ]);
  const s = summary[0];
  return {
    grossSales: roundMoney((s?.grossSales as number | undefined) ?? 0),
    platformCommission: roundMoney((s?.platformCommission as number | undefined) ?? 0),
    netEarnings: roundMoney((s?.netEarnings as number | undefined) ?? 0),
    commissionRate: 0.1,
    history: history.map((h) => ({
      month: h._id,
      gross: roundMoney(h.gross as number),
      commission: roundMoney(h.commission as number),
      net: roundMoney(h.net as number),
    })),
  };
}

export async function sellerReviews(
  sellerId: string,
  query: { productId?: string; rating?: number; page: number; limit: number },
) {
  const own = await products().find({ sellerId }).project({ _id: 1, name: 1 }).toArray();
  const ownIds = own.map((p) => String(p._id));
  const nameById = new Map(own.map((p) => [String(p._id), p.name]));
  const filter: Record<string, unknown> = {
    productId: query.productId ? query.productId : { $in: ownIds },
    isRemoved: { $ne: true },
  };
  if (query.productId && !ownIds.includes(query.productId)) {
    return { items: [], total: 0 };
  }
  if (query.rating) filter.rating = query.rating;
  const [items, total] = await Promise.all([
    reviews()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
    reviews().countDocuments(filter),
  ]);
  return {
    items: items.map((r) => ({
      ...r,
      _id: String(r._id),
      id: String(r._id),
      productName: nameById.get(r.productId) ?? "Digital product",
    })),
    total,
  };
}

/* ---------------- Seller profile & verification ---------------- */

export async function updateSellerProfile(
  sellerId: string,
  input: z.infer<typeof sellerProfileBody>,
) {
  const { storeName, storeDescription, ...profile } = input;
  const set: Record<string, unknown> = { ...profile, updatedAt: new Date() };
  if (storeName !== undefined) set["sellerApplication.storeName"] = storeName;
  if (storeDescription !== undefined) set["sellerApplication.storeDescription"] = storeDescription;
  await users().updateOne({ _id: userObjectId(sellerId) }, { $set: set });
  const user = await users().findOne({ _id: userObjectId(sellerId) });
  if (!user) throw new ApiError(404, "User not found");
  return publicUser(user);
}

/** Optional 4: admin approves/rejects; approval shows a verified badge. */
export async function submitVerification(sellerId: string, info: string) {
  const user = await users().findOne({ _id: userObjectId(sellerId) });
  if (!user) throw new ApiError(404, "User not found");
  if (user.sellerVerification?.status === "pending") {
    throw new ApiError(409, "Your verification request is already pending review");
  }
  if (user.sellerVerification?.status === "approved") {
    throw new ApiError(409, "Your seller account is already verified");
  }
  await users().updateOne(
    { _id: user._id },
    {
      $set: {
        sellerVerification: {
          status: "pending",
          info,
          verifiedBadge: false,
          submittedAt: new Date(),
        },
        updatedAt: new Date(),
      },
    },
  );
  return getApplication(sellerId);
}
