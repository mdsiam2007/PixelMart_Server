import { env } from "../../config/env.js";
import { products } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { publicProduct } from "../../utils/serialize.js";
import type { ProductDoc } from "../../types/index.js";
import { publicProductPipeline } from "../products/products.service.js";

interface AiPick {
  productId: string;
  reason: string;
}

/**
 * Mandatory AI product recommendations.
 * The approved catalog is sent as context to Gemini (backend env key only);
 * the model must answer with product ids from that catalog, and only ids
 * that really exist are returned. No key / upstream failure => clean
 * 503/502, never a fabricated recommendation.
 */
export async function recommendProducts(query: string, limit: number) {
  if (!env.aiApiKey) {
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

  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.aiModel}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.aiApiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
        }),
      },
    );
  } catch {
    throw new ApiError(502, "AI service is unreachable right now, please try again later");
  }
  if (!response.ok) {
    throw new ApiError(502, "AI service could not generate recommendations right now");
  }

  const data = (await response.json().catch(() => null)) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null;
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new ApiError(502, "AI service returned an empty response");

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
