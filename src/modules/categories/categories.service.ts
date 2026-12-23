import { categories } from "../../db/collections.js";

export const PLATFORM_DOC_SLUG = "__platform__";

export async function listActiveCategories() {
  const docs = await categories()
    .find({ isActive: true, slug: { $ne: PLATFORM_DOC_SLUG } })
    .sort({ name: 1 })
    .toArray();
  return docs.map((c) => ({
    id: String(c._id),
    _id: String(c._id),
    name: c.name,
    slug: c.slug,
    description: c.description ?? "",
    isActive: c.isActive,
    createdAt: c.createdAt,
  }));
}
