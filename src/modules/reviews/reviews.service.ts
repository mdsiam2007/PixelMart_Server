import { ObjectId } from "mongodb";
import { orders, products, reviews } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { roundMoney } from "../../utils/pricing.js";

async function refreshProductRating(productId: string): Promise<void> {
  const [stats] = await reviews()
    .aggregate([
      { $match: { productId, isRemoved: { $ne: true } } },
      { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();
  await products().updateOne(
    { _id: new ObjectId(productId) },
    {
      $set: {
        averageRating: stats ? roundMoney(stats.average as number) : 0,
        reviewCount: stats ? (stats.count as number) : 0,
        updatedAt: new Date(),
      },
    },
  );
}

function serializeReview<T extends { _id: unknown }>(review: T) {
  return { ...review, _id: String(review._id), id: String(review._id) };
}

export async function createReview(
  buyerId: string,
  input: { productId: string; rating: number; comment: string },
) {
  const product = await products().findOne({ _id: new ObjectId(input.productId) });
  if (!product || product.status !== "approved") throw new ApiError(404, "Product not found");
  if (product.sellerId === buyerId) {
    throw new ApiError(403, "Sellers cannot review their own products");
  }
  const paidOrder = await orders().findOne({
    buyerId,
    paymentStatus: "paid",
    "items.productId": input.productId,
  });
  if (!paidOrder) {
    throw new ApiError(403, "Only verified purchasers can review this product");
  }

  const existing = await reviews().findOne({ productId: input.productId, buyerId });
  const now = new Date();
  if (existing && !existing.isRemoved) {
    throw new ApiError(409, "You have already reviewed this product");
  }
  if (existing) {
    // A moderated (removed) review is revived instead of violating the
    // unique productId+buyerId index.
    await reviews().updateOne(
      { _id: existing._id },
      {
        $set: {
          rating: input.rating,
          comment: input.comment,
          isRemoved: false,
          moderationReason: null,
          orderId: String(paidOrder._id),
          updatedAt: now,
        },
      },
    );
    await refreshProductRating(input.productId);
    const revived = await reviews().findOne({ _id: existing._id });
    return serializeReview(revived!);
  }

  const doc = {
    _id: new ObjectId(),
    productId: input.productId,
    buyerId,
    orderId: String(paidOrder._id),
    rating: input.rating,
    comment: input.comment,
    isRemoved: false,
    moderationReason: null,
    createdAt: now,
    updatedAt: now,
  };
  await reviews().insertOne(doc);
  await refreshProductRating(input.productId);
  return serializeReview(doc);
}

export async function updateReview(
  buyerId: string,
  reviewId: string,
  input: { rating?: number; comment?: string },
) {
  const review = await reviews().findOne({ _id: new ObjectId(reviewId) });
  if (!review || review.isRemoved) throw new ApiError(404, "Review not found");
  if (review.buyerId !== buyerId) throw new ApiError(403, "You can only edit your own reviews");
  await reviews().updateOne(
    { _id: review._id },
    { $set: { ...input, updatedAt: new Date() } },
  );
  await refreshProductRating(review.productId);
  const updated = await reviews().findOne({ _id: review._id });
  return serializeReview(updated!);
}

export async function deleteReview(buyerId: string, reviewId: string) {
  const review = await reviews().findOne({ _id: new ObjectId(reviewId) });
  if (!review) throw new ApiError(404, "Review not found");
  if (review.buyerId !== buyerId) throw new ApiError(403, "You can only delete your own reviews");
  await reviews().deleteOne({ _id: review._id });
  await refreshProductRating(review.productId);
  return { deleted: true };
}

export async function myReviews(buyerId: string, page: number, limit: number) {
  const filter = { buyerId, isRemoved: { $ne: true } };
  const [items, total] = await Promise.all([
    reviews()
      .aggregate([
        { $match: filter },
        {
          $addFields: {
            productObjectId: {
              $convert: { input: "$productId", to: "objectId", onError: null, onNull: null },
            },
          },
        },
        { $lookup: { from: "products", localField: "productObjectId", foreignField: "_id", as: "productDocs" } },
        {
          $addFields: {
            productName: { $ifNull: [{ $arrayElemAt: ["$productDocs.name", 0] }, "Digital product"] },
            productThumbnail: { $arrayElemAt: ["$productDocs.thumbnailUrl", 0] },
          },
        },
        { $project: { productDocs: 0, productObjectId: 0 } },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ])
      .toArray(),
    reviews().countDocuments(filter),
  ]);
  return { items: items.map((r) => serializeReview(r as { _id: unknown })), total };
}

export { refreshProductRating };
