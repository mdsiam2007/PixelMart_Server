import { ObjectId } from "mongodb";
import { products, users } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { publicProductPipeline } from "../products/products.service.js";
import { publicProduct } from "../../utils/serialize.js";
import type { ProductDoc } from "../../types/index.js";

async function userObjectId(userId: string): Promise<ObjectId> {
  if (!ObjectId.isValid(userId)) throw new ApiError(401, "Invalid user session");
  return new ObjectId(userId);
}

export async function getWishlist(userId: string) {
  const user = await users().findOne({ _id: await userObjectId(userId) });
  const ids = (user?.wishlist ?? []).filter((id) => ObjectId.isValid(id));
  if (ids.length === 0) return [];
  const docs = await products()
    .aggregate([
      { $match: { _id: { $in: ids.map((id) => new ObjectId(id)) }, status: "approved" } },
      ...publicProductPipeline(),
    ])
    .toArray();
  return docs.map((d) => publicProduct(d as unknown as ProductDoc));
}

export async function addToWishlist(userId: string, productId: string) {
  const product = await products().findOne({ _id: new ObjectId(productId), status: "approved" });
  if (!product) throw new ApiError(404, "Product not found");
  // $addToSet keeps the embedded wishlist duplicate-free (Optional 1).
  await users().updateOne(
    { _id: await userObjectId(userId) },
    { $addToSet: { wishlist: productId }, $set: { updatedAt: new Date() } },
  );
  return getWishlist(userId);
}

export async function removeFromWishlist(userId: string, productId: string) {
  await users().updateOne(
    { _id: await userObjectId(userId) },
    { $pull: { wishlist: productId }, $set: { updatedAt: new Date() } },
  );
  return getWishlist(userId);
}
