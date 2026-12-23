import { ObjectId, type Document } from "mongodb";
import { categories, products, reviews, users } from "../../db/collections.js";
import type { ProductDoc } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";
import { publicProduct } from "../../utils/serialize.js";
import { escapeRegex } from "../../utils/slug.js";
import type { ProductListQuery } from "./products.validation.js";

const SORTS: Record<ProductListQuery["sort"], Document> = {
  price_asc: { effectivePrice: 1, createdAt: -1 },
  price_desc: { effectivePrice: -1, createdAt: -1 },
  recent: { createdAt: -1 },
  best_selling: { totalSales: -1, averageRating: -1, createdAt: -1 },
};

/** Aggregation stage that joins seller + category display fields and strips
 *  the private fileStorageKey from every public result. */
export function publicProductPipeline(): Document[] {
  return [
    {
      $addFields: {
        effectivePrice: {
          $cond: [
            { $and: [{ $ne: ["$discountPrice", null] }, { $gt: ["$discountPrice", 0] }] },
            "$discountPrice",
            "$regularPrice",
          ],
        },
        sellerObjectId: {
          $convert: { input: "$sellerId", to: "objectId", onError: null, onNull: null },
        },
        categoryObjectId: {
          $convert: { input: "$categoryId", to: "objectId", onError: null, onNull: null },
        },
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "sellerObjectId",
        foreignField: "_id",
        as: "sellerDocs",
      },
    },
    {
      $lookup: {
        from: "categories",
        localField: "categoryObjectId",
        foreignField: "_id",
        as: "categoryDocs",
      },
    },
    {
      $addFields: {
        sellerName: { $ifNull: [{ $arrayElemAt: ["$sellerDocs.name", 0] }, "Unknown seller"] },
        sellerProfileImage: { $arrayElemAt: ["$sellerDocs.profileImage", 0] },
        sellerVerified: {
          $ifNull: [{ $arrayElemAt: ["$sellerDocs.sellerVerification.verifiedBadge", 0] }, false],
        },
        categoryName: { $ifNull: [{ $arrayElemAt: ["$categoryDocs.name", 0] }, "Uncategorized"] },
      },
    },
    { $project: { fileStorageKey: 0, sellerDocs: 0, categoryDocs: 0, sellerObjectId: 0, categoryObjectId: 0 } },
  ];
}

function serialize(doc: Document): Record<string, unknown> {
  return publicProduct(doc as unknown as ProductDoc & { sellerName?: string; categoryName?: string });
}

export async function listPublicProducts(query: ProductListQuery) {
  const match: Document = { status: "approved" };

  if (query.category) {
    const category = ObjectId.isValid(query.category)
      ? await categories().findOne({ _id: new ObjectId(query.category) })
      : await categories().findOne({ slug: query.category });
    // Unknown category simply yields an empty result set.
    match.categoryId = category ? String(category._id) : "__none__";
  }
  if (query.fileType) match.fileType = query.fileType;
  if (query.rating != null) match.averageRating = { $gte: query.rating };
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    match.$or = [
      { name: pattern },
      { shortDescription: pattern },
      { fullDescription: pattern },
      { tags: pattern },
    ];
  }

  const priceMatch: Document = {};
  if (query.minPrice != null) priceMatch.$gte = query.minPrice;
  if (query.maxPrice != null) priceMatch.$lte = query.maxPrice;

  const pipeline: Document[] = [
    { $match: match },
    ...publicProductPipeline(),
    ...(Object.keys(priceMatch).length ? [{ $match: { effectivePrice: priceMatch } }] : []),
    { $sort: SORTS[query.sort] },
    {
      $facet: {
        items: [{ $skip: (query.page - 1) * query.limit }, { $limit: query.limit }],
        total: [{ $count: "count" }],
      },
    },
  ];

  const [result] = await products().aggregate(pipeline).toArray();
  const items = (result?.items ?? []) as Document[];
  const total = (result?.total?.[0]?.count as number | undefined) ?? 0;
  return { items: items.map(serialize), total };
}

export async function featuredProducts(limit = 6) {
  const docs = await products()
    .aggregate([
      { $match: { status: "approved" } },
      ...publicProductPipeline(),
      { $sort: { averageRating: -1, totalSales: -1, createdAt: -1 } },
      { $limit: limit },
    ])
    .toArray();
  return docs.map(serialize);
}

export async function trendingProducts(limit = 8) {
  const docs = await products()
    .aggregate([
      { $match: { status: "approved" } },
      ...publicProductPipeline(),
      { $sort: { totalSales: -1, averageRating: -1 } },
      { $limit: limit },
    ])
    .toArray();
  return docs.map(serialize);
}

export async function recentlyAddedProducts(limit = 8) {
  const docs = await products()
    .aggregate([
      { $match: { status: "approved" } },
      ...publicProductPipeline(),
      { $sort: { createdAt: -1 } },
      { $limit: limit },
    ])
    .toArray();
  return docs.map(serialize);
}

export async function productDetails(id: string) {
  const [doc] = await products()
    .aggregate([
      { $match: { _id: new ObjectId(id), status: "approved" } },
      ...publicProductPipeline(),
      { $limit: 1 },
    ])
    .toArray();
  if (!doc) throw new ApiError(404, "Product not found");

  const productReviews = await reviews()
    .aggregate([
      { $match: { productId: id, isRemoved: { $ne: true } } },
      {
        $addFields: {
          buyerObjectId: { $convert: { input: "$buyerId", to: "objectId", onError: null, onNull: null } },
        },
      },
      { $lookup: { from: "users", localField: "buyerObjectId", foreignField: "_id", as: "buyerDocs" } },
      {
        $addFields: {
          reviewerName: { $ifNull: [{ $arrayElemAt: ["$buyerDocs.name", 0] }, "Verified buyer"] },
          reviewerImage: { $arrayElemAt: ["$buyerDocs.profileImage", 0] },
        },
      },
      { $project: { buyerDocs: 0, buyerObjectId: 0 } },
      { $sort: { createdAt: -1 } },
    ])
    .toArray();

  return {
    ...serialize(doc),
    reviews: productReviews.map((r) => ({ ...r, _id: String(r._id), id: String(r._id) })),
  };
}

export async function compareProducts(ids: string[]) {
  const docs = await products()
    .aggregate([
      { $match: { _id: { $in: ids.map((id) => new ObjectId(id)) }, status: "approved" } },
      ...publicProductPipeline(),
    ])
    .toArray();
  const byId = new Map(docs.map((d) => [String(d._id), serialize(d)]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

export async function featuredCreators(limit = 8) {
  const docs = await users()
    .aggregate([
      { $match: { role: "seller", status: { $ne: "blocked" } } },
      {
        $lookup: {
          from: "products",
          let: { sellerId: { $toString: "$_id" } },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ["$sellerId", "$$sellerId"] }, { $eq: ["$status", "approved"] }] } } },
            { $count: "count" },
          ],
          as: "productCounts",
        },
      },
      {
        $addFields: {
          publishedProductCount: { $ifNull: [{ $arrayElemAt: ["$productCounts.count", 0] }, 0] },
        },
      },
      { $sort: { publishedProductCount: -1, createdAt: 1 } },
      { $limit: limit },
      {
        $project: {
          name: 1,
          profileImage: 1,
          bio: 1,
          publishedProductCount: 1,
          storeName: "$sellerApplication.storeName",
          verifiedBadge: { $ifNull: ["$sellerVerification.verifiedBadge", false] },
        },
      },
    ])
    .toArray();
  return docs.map((d) => ({ ...d, _id: String(d._id), id: String(d._id) }));
}

export async function sellerPublicProfile(id: string) {
  if (!ObjectId.isValid(id)) throw new ApiError(404, "Seller not found");
  const seller = await users().findOne({ _id: new ObjectId(id), role: "seller" });
  if (!seller) throw new ApiError(404, "Seller not found");
  const sellerProducts = await products()
    .aggregate([
      { $match: { sellerId: id, status: "approved" } },
      ...publicProductPipeline(),
      { $sort: { totalSales: -1, createdAt: -1 } },
    ])
    .toArray();
  return {
    id,
    name: seller.name,
    profileImage: seller.profileImage ?? null,
    bio: seller.bio ?? "",
    storeName: seller.sellerApplication?.storeName ?? seller.name,
    storeDescription: seller.sellerApplication?.storeDescription ?? "",
    verifiedBadge: seller.sellerVerification?.verifiedBadge ?? false,
    publishedProductCount: sellerProducts.length,
    products: sellerProducts.map(serialize),
  };
}

export async function featuredReviews(limit = 8) {
  const docs = await reviews()
    .aggregate([
      { $match: { isRemoved: { $ne: true } } },
      { $sort: { rating: -1, createdAt: -1 } },
      { $limit: limit },
      {
        $addFields: {
          buyerObjectId: { $convert: { input: "$buyerId", to: "objectId", onError: null, onNull: null } },
          productObjectId: { $convert: { input: "$productId", to: "objectId", onError: null, onNull: null } },
        },
      },
      { $lookup: { from: "users", localField: "buyerObjectId", foreignField: "_id", as: "buyerDocs" } },
      { $lookup: { from: "products", localField: "productObjectId", foreignField: "_id", as: "productDocs" } },
      {
        $addFields: {
          reviewerName: { $ifNull: [{ $arrayElemAt: ["$buyerDocs.name", 0] }, "Verified buyer"] },
          reviewerImage: { $arrayElemAt: ["$buyerDocs.profileImage", 0] },
          productName: { $ifNull: [{ $arrayElemAt: ["$productDocs.name", 0] }, "Digital product"] },
        },
      },
      { $project: { buyerDocs: 0, productDocs: 0, buyerObjectId: 0, productObjectId: 0 } },
    ])
    .toArray();
  return docs.map((d) => ({ ...d, _id: String(d._id), id: String(d._id) }));
}
