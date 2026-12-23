import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../utils/ApiError.js";
import { uploadImageToImgbb } from "../modules/uploads/uploads.service.js";
import { uploadImageBody } from "../modules/uploads/uploads.validation.js";

const SAMPLE_BASE64 = Buffer.from("pixelmart-test-image-bytes".repeat(8)).toString("base64");

test("upload without an ImgBB key returns a clean 503", async () => {
  await assert.rejects(
    () => uploadImageToImgbb(SAMPLE_BASE64, "test", undefined),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 503 &&
      error.message === "Image upload is not configured",
  );
});

test("upload maps ImgBB urls and never returns delete_url or the key", async () => {
  let seenUrl = "";
  const fakeFetch = (async (url: string | URL | Request) => {
    seenUrl = String(url);
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          url: "https://i.ibb.co/full.png",
          display_url: "https://i.ibb.co/display.png",
          thumb: { url: "https://i.ibb.co/thumb.png" },
          delete_url: "https://ibb.co/delete/secret-token",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const result = await uploadImageToImgbb(SAMPLE_BASE64, "cover", "test-key", fakeFetch);
  assert.deepEqual(result, {
    url: "https://i.ibb.co/full.png",
    displayUrl: "https://i.ibb.co/display.png",
    thumbUrl: "https://i.ibb.co/thumb.png",
  });
  assert.ok(seenUrl.startsWith("https://api.imgbb.com/1/upload?key="));
  assert.ok(!JSON.stringify(result).includes("delete"));
  assert.ok(!JSON.stringify(result).includes("test-key"));
});

test("ImgBB failure becomes a friendly 502 without upstream details", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify({ error: { message: "Invalid API key" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

  await assert.rejects(
    () => uploadImageToImgbb(SAMPLE_BASE64, undefined, "bad-key", fakeFetch),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 502 &&
      !error.message.includes("bad-key") &&
      !error.message.includes("Invalid API key"),
  );
});

test("upload validation strips data-url prefix and sanitizes the name", () => {
  const parsed = uploadImageBody.parse({
    image: `data:image/png;base64,${SAMPLE_BASE64}`,
    name: "my cover (1).png",
  });
  assert.equal(parsed.image, SAMPLE_BASE64);
  assert.equal(parsed.name, "my-cover--1-.png");
});

test("upload validation rejects non-base64 and oversized images", () => {
  assert.equal(uploadImageBody.safeParse({ image: "not base64!!".repeat(20) }).success, false);
  assert.equal(
    uploadImageBody.safeParse({ image: "A".repeat(3_600_001) }).success,
    false,
  );
});
