import { z } from "zod";

/**
 * Base64 image upload body. The client resizes/compresses before sending;
 * the cap keeps the JSON body under the serverless payload limit
 * (~3.6M base64 chars ≈ 2.7 MB of image data). A `data:image/...;base64,`
 * prefix is accepted and stripped, so clients may send either form.
 */
export const MAX_IMAGE_BASE64_LENGTH = 3_600_000;

const DATA_URL_PREFIX = /^data:image\/[a-zA-Z0-9.+-]+;base64,/;
const BASE64_CHARS = /^[A-Za-z0-9+/]+={0,2}$/;

export const uploadImageBody = z.object({
  image: z
    .string({ message: "Image data is required" })
    .trim()
    .min(100, "Image data is too small to be a valid image")
    .max(
      MAX_IMAGE_BASE64_LENGTH,
      "Image is too large — please choose a smaller image (max about 2.5 MB)",
    )
    .transform((value) => value.replace(DATA_URL_PREFIX, "").replace(/\s/g, ""))
    .refine((value) => BASE64_CHARS.test(value), {
      message: "Image must be base64-encoded image data",
    }),
  name: z
    .string()
    .trim()
    .max(100)
    .transform((value) => value.replace(/[^a-zA-Z0-9._-]/g, "-"))
    .optional(),
});

export type UploadImageBody = z.infer<typeof uploadImageBody>;
