import { ObjectId } from "mongodb";
import { orders, products, reviews, users } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { roundMoney } from "../../utils/pricing.js";
import { publicUser } from "../../utils/serialize.js";
import { serializeOrder } from "../orders/orders.service.js";

export async function buyerDashboard(buyerId: string) {
  const [stats] = await orders()
    .aggregate([
      { $match: { buyerId, paymentStatus: "paid" } },
      {
        $group: {
          _id: null,
          totalPurchases: { $sum: 1 },
          totalSpent: { $sum: "$finalAmount" },
          productIds: { $push: "$items.productId" },
        },
      },
    ])
    .toArray();
  const downloadable = new Set<string>(
    ((stats?.productIds as string[][] | undefined) ?? []).flat(),
  );
  const [totalReviews, recentPurchases, user] = await Promise.all([
    reviews().countDocuments({ buyerId, isRemoved: { $ne: true } }),
    orders().find({ buyerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    ObjectId.isValid(buyerId) ? users().findOne({ _id: new ObjectId(buyerId) }) : null,
  ]);

  const history = [...(user?.downloadHistory ?? [])].reverse().slice(0, 5);
  const historyProducts = history.length
    ? await products()
        .find({ _id: { $in: history.map((h) => new ObjectId(h.productId)) } })
        .project({ name: 1, thumbnailUrl: 1 })
        .toArray()
    : [];
  const byId = new Map(historyProducts.map((p) => [String(p._id), p]));

  return {
    totalPurchases: (stats?.totalPurchases as number | undefined) ?? 0,
    totalSpent: roundMoney((stats?.totalSpent as number | undefined) ?? 0),
    downloadableProducts: downloadable.size,
    totalReviews,
    recentPurchases: recentPurchases.map(serializeOrder),
    recentDownloads: history.map((h) => ({
      productId: h.productId,
      title: byId.get(h.productId)?.name ?? "Digital product",
      thumbnailUrl: byId.get(h.productId)?.thumbnailUrl ?? null,
      downloadedAt: h.downloadedAt,
    })),
  };
}

export async function buyerPurchases(buyerId: string, page: number, limit: number) {
  const filter = { buyerId };
  const [items, total] = await Promise.all([
    orders()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    orders().countDocuments(filter),
  ]);

  // Optional 5: attach product update notices to purchased items.
  const productIds = [...new Set(items.flatMap((o) => o.items.map((i) => i.productId)))];
  const productDocs = productIds.length
    ? await products()
        .find({ _id: { $in: productIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } })
        .project({ updateNotices: 1, thumbnailUrl: 1 })
        .toArray()
    : [];
  const byId = new Map(productDocs.map((p) => [String(p._id), p]));

  return {
    items: items.map((order) => ({
      ...serializeOrder(order),
      items: order.items.map((item) => ({
        ...item,
        thumbnailUrl: byId.get(item.productId)?.thumbnailUrl ?? null,
        updateNotices:
          order.paymentStatus === "paid" ? byId.get(item.productId)?.updateNotices ?? [] : [],
      })),
    })),
    total,
  };
}

export async function getProfile(userId: string) {
  if (!ObjectId.isValid(userId)) throw new ApiError(401, "Invalid user session");
  const user = await users().findOne({ _id: new ObjectId(userId) });
  if (!user) throw new ApiError(404, "User not found");
  return publicUser(user);
}

export async function updateProfile(
  userId: string,
  input: { name?: string; profileImage?: string; phone?: string; bio?: string },
) {
  if (!ObjectId.isValid(userId)) throw new ApiError(401, "Invalid user session");
  // Zod schema strips role/status, so they can never be changed here.
  await users().updateOne(
    { _id: new ObjectId(userId) },
    { $set: { ...input, updatedAt: new Date() } },
  );
  return getProfile(userId);
}
