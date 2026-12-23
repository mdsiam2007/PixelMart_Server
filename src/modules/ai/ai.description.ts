import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { generateAiJson, type AiProviderConfig } from "./ai.provider.js";

export interface ProductDescriptionInput {
  name: string;
  categoryName?: string;
  fileType?: string;
  keywords?: string;
  existingShortDescription?: string;
}

export interface GeneratedProductDescription {
  shortDescription: string;
  fullDescription: string;
  tags: string[];
}

/** Client form cap for the card-ready short description. */
const SHORT_MAX = 300;
const FULL_MAX = 4000;
const TAGS_MAX = 8;

export function buildDescriptionPrompt(input: ProductDescriptionInput): string {
  const facts = [
    `Product name: ${input.name}`,
    input.categoryName ? `Category: ${input.categoryName}` : null,
    input.fileType ? `File type / format: ${input.fileType}` : null,
    input.keywords ? `Seller keywords: ${input.keywords}` : null,
    input.existingShortDescription
      ? `Seller's current short description (improve on it, keep its facts): ${input.existingShortDescription}`
      : null,
  ].filter(Boolean);

  return [
    "You are a professional marketplace copywriter for PixelMart, a",
    "multi-vendor marketplace for digital products (templates, UI kits,",
    "source code, graphics, LUTs, e-books, presentation templates).",
    "Write sales copy in English for the product below, based ONLY on",
    "the facts given.",
    "",
    "Rules:",
    "- Never invent specific numbers that were not given: no file counts,",
    "  file sizes, prices, discounts, ratings, sales figures, version",
    "  numbers, or compatibility claims beyond what the name/facts imply.",
    "- Generic-but-concrete is good: describe the outcome, the workflow",
    "  it fits, and who benefits, without fake specifics.",
    "- No hype words like 'best in the world', no ALL CAPS, no emojis.",
    "",
    "Reply with ONLY valid JSON in this exact shape:",
    '{"shortDescription":"...","fullDescription":"...","tags":["..."]}',
    "",
    "- shortDescription: 1-2 sentences, at most 280 characters, written",
    "  for a product card. Lead with the benefit.",
    "- fullDescription: plain text (no markdown headers, no **bold**),",
    "  structured with blank lines between sections:",
    "  1) An intro paragraph (2-3 sentences).",
    "  2) A line 'What's inside:' followed by 4-6 bullet lines, each",
    "     starting with '- ', describing what the buyer receives in",
    "     general terms consistent with the product name.",
    "  3) A line 'Who it's for:' followed by 1-2 sentences.",
    "  4) A line 'Requirements & licence:' followed by 1-2 sentences",
    "     (software/format needed if implied by the facts, instant",
    "     download after payment, personal/commercial use as typical",
    "     for this product type — keep it general).",
    "- tags: 5-8 short lowercase search tags (1-3 words each), no '#'.",
    "",
    ...facts,
  ].join("\n");
}

/** Trim to a max length on a word boundary where possible. */
function clampText(value: string, max: number): string {
  const text = value.trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * Parse + validate the model's JSON. Lengths are clamped server-side so
 * the result always fits the product form; unusable output is a clean
 * 502, never a fabricated description.
 */
export function parseProductDescription(text: string): GeneratedProductDescription {
  interface RawDescription {
    shortDescription?: unknown;
    fullDescription?: unknown;
    tags?: unknown;
  }
  let parsed: RawDescription | null = null;
  try {
    parsed = JSON.parse(text) as RawDescription;
  } catch {
    parsed = null;
  }

  const short = typeof parsed?.shortDescription === "string" ? parsed.shortDescription : "";
  const full = typeof parsed?.fullDescription === "string" ? parsed.fullDescription : "";
  if (short.trim().length < 10 || full.trim().length < 20) {
    throw new ApiError(502, "AI description generator returned an unusable response, please try again");
  }

  const seen = new Set<string>();
  const tags: string[] = [];
  if (Array.isArray(parsed?.tags)) {
    for (const raw of parsed.tags) {
      if (typeof raw !== "string") continue;
      const tag = raw.trim().toLowerCase().replace(/^#+/, "").slice(0, 30).trim();
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
      if (tags.length >= TAGS_MAX) break;
    }
  }

  return {
    shortDescription: clampText(short, SHORT_MAX),
    fullDescription: clampText(full, FULL_MAX),
    tags,
  };
}

/**
 * AI description generator for the seller product form: product name
 * (+ optional category/file type/keywords) in, card-ready short
 * description, structured full description and tags out. Same Groq
 * round-robin provider as recommendations/chat; keys stay backend-only.
 */
export async function generateProductDescription(
  input: ProductDescriptionInput,
  config: AiProviderConfig = {
    groqApiKeys: env.groqApiKeys,
    groqModel: env.groqModel,
    groqFallbackModel: env.groqFallbackModel,
    geminiApiKey: env.aiApiKey,
    geminiModel: env.aiModel,
  },
  fetchFn: typeof fetch = fetch,
) {
  if (config.groqApiKeys.length === 0 && !config.geminiApiKey) {
    throw new ApiError(503, "AI description generator is not configured yet");
  }

  const generation = await generateAiJson(
    buildDescriptionPrompt(input),
    config,
    fetchFn,
    {
      notConfiguredMessage: "AI description generator is not configured yet",
      failureMessage: "AI description generator could not respond right now, please try again later",
      temperature: 0.7,
    },
  );

  return {
    ...parseProductDescription(generation.text),
    provider: generation.provider,
    model: generation.model,
  };
}
