import { env } from "../../config/env.js";
import { products } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { publicProduct } from "../../utils/serialize.js";
import type { ProductDoc } from "../../types/index.js";
import { publicProductPipeline } from "../products/products.service.js";
import { generateAiJson } from "./ai.provider.js";

interface AiPick {
  productId: string;
  reason: string;
}

/**
 * Mandatory AI product recommendations.
 * The approved catalog is sent as context to the AI provider through the
 * backend only: Groq first (round-robin key rotation + fallback model),
 * Gemini as the last resort. The model must answer with product ids from
 * that catalog, and only ids that really exist are returned. No provider
 * configured / every attempt failed => clean 503/502, never a fabricated
 * recommendation.
 */
export async function recommendProducts(query: string, limit: number) {
  if (env.groqApiKeys.length === 0 && !env.aiApiKey) {
    throw new ApiError(503, "AI recommendations are not configured yet");
  }

  const catalogDocs = await products()
    .aggregate([
      { $match: { status: "approved" } },
      ...publicProductPipeline(),
      { $sort: { totalSales: -1, averageRating: -1 } },
      { $limit: 60 },
    ])
    .toArray();
  if (catalogDocs.length === 0) {
    return { summary: "No approved products are available yet.", recommendations: [] };
  }

  const catalog = catalogDocs.map((p) => ({
    id: String(p._id),
    name: p.name,
    category: p.categoryName,
    price: p.effectivePrice,
    rating: p.averageRating,
    tags: p.tags,
    fileType: p.fileType,
    description: p.shortDescription,
  }));

  const prompt = [
    "You are the PixelMart marketplace assistant. Recommend digital products",
    "from the catalog below for the user request. Only use product ids that",
    "exist in the catalog. Reply with ONLY valid JSON in this shape:",
    '{"summary":"one short sentence","recommendations":[{"productId":"...","reason":"short reason"}]}',
    `Return at most ${limit} recommendations, best matches first.`,
    "",
    `User request: ${query}`,
    "",
    `Catalog: ${JSON.stringify(catalog)}`,
  ].join("\n");

  const { text } = await generateAiJson(prompt, {
    groqApiKeys: env.groqApiKeys,
    groqModel: env.groqModel,
    groqFallbackModel: env.groqFallbackModel,
    geminiApiKey: env.aiApiKey,
    geminiModel: env.aiModel,
  });

  let parsed: { summary?: string; recommendations?: AiPick[] };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new ApiError(502, "AI service returned an unreadable response");
  }

  const byId = new Map(catalogDocs.map((p) => [String(p._id), p]));
  const recommendations = (parsed.recommendations ?? [])
    .filter((pick) => pick && byId.has(pick.productId))
    .slice(0, limit)
    .map((pick) => ({
      product: publicProduct(byId.get(pick.productId) as unknown as ProductDoc),
      reason: String(pick.reason ?? "").slice(0, 300),
    }));

  return {
    summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 500) : "",
    recommendations,
  };
}
