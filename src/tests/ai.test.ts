import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../utils/ApiError.js";
import {
  generateAiJson,
  resetGroqRoundRobin,
  type AiProviderConfig,
} from "../modules/ai/ai.provider.js";

const KEYS = ["groq-key-1", "groq-key-2", "groq-key-3"];

function config(overrides: Partial<AiProviderConfig> = {}): AiProviderConfig {
  return {
    groqApiKeys: KEYS,
    groqModel: "openai/gpt-oss-120b",
    groqFallbackModel: "openai/gpt-oss-20b",
    geminiModel: "gemini-2.5-flash",
    ...overrides,
  };
}

interface SeenCall {
  url: string;
  key: string | null;
  model: string | null;
}

function groqOk(): Response {
  return new Response(
    JSON.stringify({
      choices: [
        { message: { content: '{"summary":"ok","recommendations":[]}' } },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function geminiOk(): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        { content: { parts: [{ text: '{"summary":"gemini","recommendations":[]}' }] } },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/** Mock fetch that records (url, bearer key, model) and delegates the reply. */
function mockFetch(
  calls: SeenCall[],
  reply: (call: SeenCall, index: number) => Response | Promise<Response>,
): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const auth = headers.Authorization ?? "";
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    const call: SeenCall = {
      url: String(url),
      key: auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : null,
      model: body.model ?? null,
    };
    calls.push(call);
    return reply(call, calls.length - 1);
  }) as typeof fetch;
}

test("round robin: consecutive requests start from the next key in rotation", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, () => groqOk());

  for (let i = 0; i < 4; i += 1) {
    const result = await generateAiJson("prompt", config(), fetchFn);
    assert.equal(result.provider, "groq");
    assert.equal(result.model, "openai/gpt-oss-120b");
  }

  assert.deepEqual(
    calls.map((c) => c.key),
    ["groq-key-1", "groq-key-2", "groq-key-3", "groq-key-1"],
  );
  assert.ok(calls.every((c) => c.url === "https://api.groq.com/openai/v1/chat/completions"));
});

test("failover: a 429 on the starting key retries with the next key", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, (_call, index) =>
    index === 0 ? new Response("rate limited", { status: 429 }) : groqOk(),
  );

  const result = await generateAiJson("prompt", config(), fetchFn);
  assert.equal(result.provider, "groq");
  assert.deepEqual(
    calls.map((c) => c.key),
    ["groq-key-1", "groq-key-2"],
  );
});

test("failover: network errors and bad keys move to the next key", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, (_call, index) => {
    if (index === 0) throw new Error("socket hang up");
    if (index === 1) return new Response("unauthorized", { status: 401 });
    return groqOk();
  });

  const result = await generateAiJson("prompt", config(), fetchFn);
  assert.equal(result.provider, "groq");
  assert.deepEqual(
    calls.map((c) => c.key),
    ["groq-key-1", "groq-key-2", "groq-key-3"],
  );
});

test("all keys failing on the primary model falls back to the fallback model", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, (call) =>
    call.model === "openai/gpt-oss-120b"
      ? new Response("upstream error", { status: 503 })
      : groqOk(),
  );

  const result = await generateAiJson("prompt", config(), fetchFn);
  assert.equal(result.provider, "groq");
  assert.equal(result.model, "openai/gpt-oss-20b");
  assert.deepEqual(
    calls.map((c) => `${c.model}:${c.key}`),
    [
      "openai/gpt-oss-120b:groq-key-1",
      "openai/gpt-oss-120b:groq-key-2",
      "openai/gpt-oss-120b:groq-key-3",
      "openai/gpt-oss-20b:groq-key-1",
    ],
  );
});

test("Groq fully down falls through to Gemini when AI_API_KEY is set", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, (call) =>
    call.url.includes("api.groq.com")
      ? new Response("rate limited", { status: 429 })
      : geminiOk(),
  );

  const result = await generateAiJson(
    "prompt",
    config({ geminiApiKey: "gemini-test-key" }),
    fetchFn,
  );
  assert.equal(result.provider, "gemini");
  // 3 keys x 2 models on Groq, then one Gemini call.
  assert.equal(calls.length, 7);
  assert.ok(calls[6].url.includes("generativelanguage.googleapis.com"));
});

test("no Groq keys uses the Gemini path directly", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, () => geminiOk());

  const result = await generateAiJson(
    "prompt",
    config({ groqApiKeys: [], geminiApiKey: "gemini-test-key" }),
    fetchFn,
  );
  assert.equal(result.provider, "gemini");
  assert.equal(calls.length, 1);
});

test("nothing configured returns a clean 503 without any upstream call", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, () => groqOk());

  await assert.rejects(
    () => generateAiJson("prompt", config({ groqApiKeys: [] }), fetchFn),
    (error: unknown) => error instanceof ApiError && error.statusCode === 503,
  );
  assert.equal(calls.length, 0);
});

test("every provider failing returns a clean 502 that never leaks a key", async () => {
  resetGroqRoundRobin();
  const calls: SeenCall[] = [];
  const fetchFn = mockFetch(calls, () => new Response("nope", { status: 500 }));

  await assert.rejects(
    () =>
      generateAiJson(
        "prompt",
        config({ groqFallbackModel: undefined, geminiApiKey: "gemini-test-key" }),
        fetchFn,
      ),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 502 &&
      !KEYS.some((key) => error.message.includes(key)) &&
      !error.message.includes("gemini-test-key"),
  );
  // Fallback model disabled: 3 Groq attempts + 1 Gemini attempt.
  assert.equal(calls.length, 4);
});
