import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../app.js";

let server: Server;
let base = "";

before(async () => {
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address");
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("health endpoint answers without a database", async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { success: boolean; data: { status: string } };
  assert.equal(body.success, true);
  assert.equal(body.data.status, "ok");
});

test("root endpoint answers", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
});

test("unknown route returns JSON 404", async () => {
  const res = await fetch(`${base}/api/does-not-exist`);
  assert.equal(res.status, 404);
  const body = (await res.json()) as { success: boolean };
  assert.equal(body.success, false);
});
