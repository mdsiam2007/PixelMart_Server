import { z } from "zod";
import { objectIdString, paginationQuery } from "../../utils/validation.js";

export const sellerApplyBody = z.object({
  storeName: z.string().trim().min(2).max(100),
  storeDescription: z.string().trim().min(10).max(2000),
  details: z.string().trim().max(2000).optional(),
});

const productFields = {
  name: z.string().trim().min(3).max(150),
  categoryId: objectIdString,
  shortDescription: z.string().trim().min(10).max(500),
  fullDescription: z.string().trim().min(30).max(10000),
  thumbnailUrl: z.string().trim().url().max(1000),
  previewImages: z.array(z.string().trim().url().max(1000)).max(10).default([]),
  // Private storage key or private file URL; never exposed publicly.
  fileStorageKey: z.string().trim().min(3).max(1000),
  regularPrice: z.number().positive().max(100000),
  discountPrice: z.number().positive().max(100000).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  fileType: z.string().trim().min(1).max(50),
  fileSize: z.string().trim().min(1).max(50),
};

export const createProductBody = z
  .object(productFields)
  .refine(
    (v) => v.discountPrice == null || v.discountPrice < v.regularPrice,
    { message: "Discount price must be lower than regular price", path: ["discountPrice"] },
  );

export const updateProductBody = z
  .object({
    name: productFields.name.optional(),
    categoryId: productFields.categoryId.optional(),
    shortDescription: productFields.shortDescription.optional(),
    fullDescription: productFields.fullDescription.optional(),
    thumbnailUrl: productFields.thumbnailUrl.optional(),
    previewImages: z.array(z.string().trim().url().max(1000)).max(10).optional(),
    fileStorageKey: productFields.fileStorageKey.optional(),
    regularPrice: productFields.regularPrice.optional(),
    discountPrice: productFields.discountPrice,
    tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    fileType: productFields.fileType.optional(),
    fileSize: productFields.fileSize.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const updateNoticeBody = z.object({
  version: z.string().trim().min(1).max(30),
  message: z.string().trim().min(5).max(1000),
});

export const sellerProductsQuery = z.object({
  status: z.enum(["pending", "approved", "rejected", "archived"]).optional(),
  search: z.string().trim().max(200).optional(),
  ...paginationQuery,
});

export const sellerSalesQuery = z.object({ ...paginationQuery });

export const sellerReviewsQuery = z.object({
  productId: objectIdString.optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  ...paginationQuery,
});

export const sellerProfileBody = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  profileImage: z.string().trim().url().max(1000).optional(),
  phone: z.string().trim().max(30).optional(),
  bio: z.string().trim().max(1000).optional(),
  storeName: z.string().trim().min(2).max(100).optional(),
  storeDescription: z.string().trim().max(2000).optional(),
});

export const verificationBody = z.object({
  info: z.string().trim().min(10).max(3000),
});
