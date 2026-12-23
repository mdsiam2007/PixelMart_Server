import { env } from "../../config/env.js";
import { products } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { listActiveCategories } from "../categories/categories.service.js";
import { publicProductPipeline } from "../products/products.service.js";
import { generateAiChat, type AiChatMessage } from "./ai.provider.js";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatProduct {
  id: string;
  name: string;
  price: number;
  rating: number;
  thumbnailUrl: string | null;
  categoryName: string | null;
}

const MAX_SUGGESTED_PRODUCTS = 4;
const CONTEXT_PRODUCT_LIMIT = 20;

/**
 * System prompt with PixelMart's real details plus live catalog context.
 * The assistant must never invent products, prices, discounts or policies.
 */
export function buildChatSystemPrompt(
  categoryNames: string[],
  catalog: ChatProduct[],
): string {
  return [
    "You are the PixelMart assistant, a friendly helper for the PixelMart",
    "marketplace website. Keep replies short, clear and helpful. Always reply",
    "in the same language and style the user writes in (English, Bangla script,",
    "or Banglish/Romanized Bangla).",
    "",
    "About PixelMart:",
    "- PixelMart is a multi-vendor marketplace for digital products: website",
    "  templates, UI kits, source-code packages, graphics, illustrations,",
    "  e-books, presentation templates and similar downloadable items.",
    "- Browsing: visitors can explore and search products at /explore, filter",
    "  by category, price, rating and file type, and compare up to 3 products",
    "  at /compare. Logged-in users can save items to a wishlist and use",
    "  coupon codes at checkout when they have one.",
    "- Buying: register at /register (every new account starts as a Buyer;",
    "  Google and GitHub sign-in are also available when enabled), add a product to the",
    "  cart or use Buy Now, then pay at checkout with Stripe (USD) or",
    "  SSLCommerz (BDT). After successful payment the product can be securely",
    "  downloaded from the buyer dashboard purchases page.",
    "- Selling: a Buyer applies through /become-seller; after admin approval",
    "  the same account becomes a Seller. Sellers submit products from their",
    "  dashboard; each product is listed publicly only after admin approval.",
    "  Sellers keep 90% of each sale (10% platform commission).",
    "- Reviews: only verified purchasers can review a product they bought.",
    "- Accounts: log in at /login, register at /register. There is no",
    "  email-verification or forgot-password flow.",
    "",
    "Rules:",
    "- Only mention products from the catalog context below, using their exact",
    "  names and prices. Never invent products, prices, discounts, offers or",
    "  policies. If you do not know something, say so honestly and point the",
    "  user to the relevant page (e.g. /explore, /become-seller, /login,",
    "  /register, /compare).",
    "- You cannot perform actions (buy, sell, refund, change accounts); guide",
    "  the user to the right page instead.",
    "",
    'Reply with ONLY valid JSON in this shape:',
    '{"reply":"your answer","productIds":["id-of-suggested-product"]}',
    `Include at most ${MAX_SUGGESTED_PRODUCTS} productIds, only when suggesting specific`,
    "products from the catalog; otherwise use an empty array.",
    "",
    `Categories: ${categoryNames.length ? categoryNames.join(", ") : "(none yet)"}`,
    `Catalog (approved products): ${JSON.stringify(
      catalog.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.categoryName,
        price: p.price,
        rating: p.rating,
      })),
    )}`,
  ].join("\n");
}

/**
 * Parse the model's JSON reply and map suggested ids to real catalog
 * products. Unknown/invented ids are dropped; non-JSON output is treated
 * as a plain-text reply instead of crashing.
 */
export function parseChatReply(
  text: string,
  catalog: ChatProduct[],
): { reply: string; products: ChatProduct[] } {
  let parsed: { reply?: unknown; productIds?: unknown } | null = null;
  try {
    parsed = JSON.parse(text) as { reply?: unknown; productIds?: unknown };
  } catch {
    parsed = null;
  }

  if (!parsed || typeof parsed.reply !== "string" || !parsed.reply.trim()) {
    return { reply: text.trim().slice(0, 4000), products: [] };
  }

  const byId = new Map(catalog.map((p) => [p.id, p]));
  const ids = Array.isArray(parsed.productIds) ? parsed.productIds : [];
  const seen = new Set<string>();
  const suggested: ChatProduct[] = [];
  for (const id of ids) {
    if (typeof id !== "string" || seen.has(id)) continue;
    seen.add(id);
    const product = byId.get(id);
    if (product) suggested.push(product);
    if (suggested.length >= MAX_SUGGESTED_PRODUCTS) break;
  }

  return { reply: parsed.reply.trim().slice(0, 4000), products: suggested };
}

/**
 * PixelMart assistant chat. Guests may use it; the route applies a strict
 * rate limit and blocks positively-identified blocked accounts. Uses the
 * same Groq round-robin provider (key rotation + fallback model) as
 * recommendations, with Gemini as the last resort.
 */
export async function chatWithAssistant(messages: ChatTurn[]) {
  if (env.groqApiKeys.length === 0 && !env.aiApiKey) {
    throw new ApiError(503, "AI assistant is not configured yet");
  }

  const [categoryDocs, catalogDocs] = await Promise.all([
    listActiveCategories(),
    products()
      .aggregate([
        { $match: { status: "approved" } },
        ...publicProductPipeline(),
        { $sort: { totalSales: -1, averageRating: -1 } },
        { $limit: CONTEXT_PRODUCT_LIMIT },
      ])
      .toArray(),
  ]);

  const catalog: ChatProduct[] = catalogDocs.map((p) => ({
    id: String(p._id),
    name: p.name,
    price: p.effectivePrice,
    rating: p.averageRating,
    thumbnailUrl: p.thumbnailUrl ?? null,
    categoryName: p.categoryName ?? null,
  }));

  const prompt: AiChatMessage[] = [
    {
      role: "system",
      content: buildChatSystemPrompt(
        categoryDocs.map((c) => c.name),
        catalog,
      ),
    },
    ...messages,
  ];

  const generation = await generateAiChat(prompt, {
    groqApiKeys: env.groqApiKeys,
    groqModel: env.groqModel,
    groqFallbackModel: env.groqFallbackModel,
    geminiApiKey: env.aiApiKey,
    geminiModel: env.aiModel,
  });

  const { reply, products: suggested } = parseChatReply(generation.text, catalog);
  if (!reply) {
    throw new ApiError(502, "AI assistant could not reply right now, please try again later");
  }

  return {
    reply,
    products: suggested,
    provider: generation.provider,
    model: generation.model,
  };
}
