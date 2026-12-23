import { ApiError } from "../../utils/ApiError.js";

export interface AiProviderConfig {
  /** Groq API keys in rotation order (backend env only, never exposed). */
  groqApiKeys: string[];
  groqModel: string;
  /** Tried after every key fails on the primary model; omit to disable. */
  groqFallbackModel?: string;
  /** Gemini key (AI_API_KEY) — last-resort provider when Groq is absent/down. */
  geminiApiKey?: string;
  geminiModel: string;
}

export interface AiGeneration {
  /** Raw model output; guaranteed JSON-parseable. */
  text: string;
  provider: "groq" | "gemini";
  model: string;
}

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const ATTEMPT_TIMEOUT_MS = 15_000;

/**
 * Round-robin cursor: each AI request starts from the next Groq key in
 * rotation (key1 -> key2 -> key3 -> key1 ...), so load and rate limits are
 * spread across keys. The counter is module-level, so on serverless each
 * warm instance keeps its own cursor — rotation still happens per instance,
 * it is just not globally coordinated.
 */
let roundRobinCursor = 0;

/** Test hook: restart rotation from the first key. */
export function resetGroqRoundRobin(): void {
  roundRobinCursor = 0;
}

function isJsonText(text: string | undefined): text is string {
  if (!text) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

type GroqAttempt =
  | { ok: true; text: string }
  /** This key failed (rate limit, bad key, upstream 5xx, timeout) — try the next key. */
  | { ok: false; retryNextKey: true }
  /** The request/model itself was rejected — other keys would fail the same way. */
  | { ok: false; retryNextKey: false };

async function tryGroqKey(
  prompt: string,
  model: string,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<GroqAttempt> {
  let response: Response;
  try {
    response = await fetchFn(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
  } catch {
    // Network error / timeout — the next key may succeed. Never log the key.
    return { ok: false, retryNextKey: true };
  }

  if (!response.ok) {
    const retryNextKey =
      response.status === 429 ||
      response.status === 401 ||
      response.status === 403 ||
      response.status >= 500;
    return { ok: false, retryNextKey };
  }

  const data = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const text = data?.choices?.[0]?.message?.content;
  // Empty/unreadable output counts as a failed attempt, not a result.
  return isJsonText(text) ? { ok: true, text } : { ok: false, retryNextKey: true };
}

async function tryGemini(
  prompt: string,
  config: AiProviderConfig,
  fetchFn: typeof fetch,
): Promise<string | null> {
  let response: Response;
  try {
    response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.geminiApiKey as string,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
        }),
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      },
    );
  } catch {
    return null;
  }
  if (!response.ok) return null;

  const data = (await response.json().catch(() => null)) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null;
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  return isJsonText(text) ? text : null;
}

/**
 * Generate a JSON recommendation response.
 *
 * Order of attempts:
 * 1. Groq primary model, keys in round-robin order starting from this
 *    request's rotation slot; a key that hits 429/401/403/5xx/timeout
 *    fails over to the next key.
 * 2. Groq fallback model (if configured), same key order.
 * 3. Gemini, if AI_API_KEY is set.
 *
 * No provider configured => 503. Every attempt failed => clean 502.
 * Keys and Authorization headers never appear in errors or logs, and a
 * fabricated result is never returned.
 */
export async function generateAiJson(
  prompt: string,
  config: AiProviderConfig,
  fetchFn: typeof fetch = fetch,
): Promise<AiGeneration> {
  const keys = config.groqApiKeys;
  if (keys.length === 0 && !config.geminiApiKey) {
    throw new ApiError(503, "AI recommendations are not configured yet");
  }

  if (keys.length > 0) {
    const startIndex = roundRobinCursor % keys.length;
    roundRobinCursor += 1;
    const orderedKeys = keys.map((_, i) => keys[(startIndex + i) % keys.length]);

    const models = [config.groqModel];
    if (config.groqFallbackModel && config.groqFallbackModel !== config.groqModel) {
      models.push(config.groqFallbackModel);
    }

    for (const model of models) {
      for (const apiKey of orderedKeys) {
        const attempt = await tryGroqKey(prompt, model, apiKey, fetchFn);
        if (attempt.ok) return { text: attempt.text, provider: "groq", model };
        if (!attempt.retryNextKey) break; // same failure on every key — next model
      }
    }
  }

  if (config.geminiApiKey) {
    const text = await tryGemini(prompt, config, fetchFn);
    if (text) return { text, provider: "gemini", model: config.geminiModel };
  }

  throw new ApiError(502, "AI service could not generate recommendations right now");
}
