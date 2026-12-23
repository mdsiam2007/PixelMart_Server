import { z } from "zod";
import { objectIdString } from "../../utils/validation.js";

export const wishlistBody = z.object({ productId: objectIdString });
export const wishlistParam = z.object({ productId: objectIdString });
