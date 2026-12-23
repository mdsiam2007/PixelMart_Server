import { z } from "zod";
import { objectIdString } from "../../utils/validation";

export const wishlistBody = z.object({ productId: objectIdString });
export const wishlistParam = z.object({ productId: objectIdString });
