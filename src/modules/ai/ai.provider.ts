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
  /** Raw model output. */
  text: string;
  provider: "groq" | "gemini";
  model: string;
}

export interface AiChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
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

interface ProviderCall {
  /** Groq chat-completions body without the model (added per attempt). */
  groqBody: Record<string, unknown>;
  /** Gemini generateContent body. */
  geminiBody: Record<string, unknown>;
  /** When true, non-JSON output counts as a failed attempt (recommendations). */
  requireJson: boolean;
  notConfiguredMessage: string;
  failureMessage: string;
}

type GroqAttempt =
  | { ok: true; text: string }
  /** This key failed (rate limit, bad key, upstream 5xx, timeout) — try the next key. */
  | { ok: false; retryNextKey: true }
  /** The request/model itself was rejected — other keys would fail the same way. */
  | { ok: false; retryNextKey: false };

async function tryGroqKey(
  call: ProviderCall,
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
      body: JSON.stringify({ model, ...call.groqBody }),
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
  // Empty (or, when required, non-JSON) output is a failed attempt, not a result.
  const usable = call.requireJson ? isJsonText(text) : Boolean(text?.trim());
  return usable && text ? { ok: true, text } : { ok: false, retryNextKey: true };
}

async function tryGemini(
  call: ProviderCall,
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
        body: JSON.stringify(call.geminiBody),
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
  const usable = call.requireJson ? isJsonText(text) : Boolean(text?.trim());
  return usable && text ? text : null;
}

/**
 * Shared attempt order for every AI feature:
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
async function runProviders(
  call: ProviderCall,
  config: AiProviderConfig,
  fetchFn: typeof fetch,
): Promise<AiGeneration> {
  const keys = config.groqApiKeys;
  if (keys.length === 0 && !config.geminiApiKey) {
    throw new ApiError(503, call.notConfiguredMessage);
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
        const attempt = await tryGroqKey(call, model, apiKey, fetchFn);
        if (attempt.ok) return { text: attempt.text, provider: "groq", model };
        if (!attempt.retryNextKey) break; // same failure on every key — next model
      }
    }
  }

  if (config.geminiApiKey) {
    const text = await tryGemini(call, config, fetchFn);
    if (text) return { text, provider: "gemini", model: config.geminiModel };
  }

  throw new ApiError(502, call.failureMessage);
}

/** Single-prompt JSON generation (recommendations, description generator). */
export async function generateAiJson(
  prompt: string,
  config: AiProviderConfig,
  fetchFn: typeof fetch = fetch,
  options: {
    notConfiguredMessage?: string;
    failureMessage?: string;
    temperature?: number;
  } = {},
): Promise<AiGeneration> {
  const temperature = options.temperature ?? 0.4;
  return runProviders(
    {
      groqBody: {
        messages: [{ role: "user", content: prompt }],
        temperature,
        response_format: { type: "json_object" },
      },
      geminiBody: {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature },
      },
      requireJson: true,
      notConfiguredMessage:
        options.notConfiguredMessage ?? "AI recommendations are not configured yet",
      failureMessage:
        options.failureMessage ??
        "AI service could not generate recommendations right now",
    },
    config,
    fetchFn,
  );
}

/**
 * Multi-turn chat generation (PixelMart assistant). The model is asked for
 * JSON via the system prompt, but plain-text output is accepted too — the
 * caller parses JSON when present and otherwise treats it as the reply.
 */
export async function generateAiChat(
  messages: AiChatMessage[],
  config: AiProviderConfig,
  fetchFn: typeof fetch = fetch,
): Promise<AiGeneration> {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const turns = messages.filter((m) => m.role !== "system");

  return runProviders(
    {
      groqBody: {
        messages,
        temperature: 0.6,
        response_format: { type: "json_object" },
      },
      geminiBody: {
        ...(system
          ? { systemInstruction: { parts: [{ text: system }] } }
          : {}),
        contents: turns.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: { responseMimeType: "application/json", temperature: 0.6 },
      },
      requireJson: false,
      notConfiguredMessage: "AI assistant is not configured yet",
      failureMessage: "AI assistant could not reply right now, please try again later",
    },
    config,
    fetchFn,
  );
}
