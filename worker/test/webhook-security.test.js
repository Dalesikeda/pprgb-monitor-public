import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const SECRET = "test-webhook-secret";
const OWNER = "123456";

function env(overrides = {}) {
  return {
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    OWNER_TELEGRAM_ID: OWNER,
    DB: {
      prepare() {
        throw new Error("Database must not be touched for rejected or ignored updates");
      },
    },
    ...overrides,
  };
}

function request(body, secret = SECRET) {
  return new Request("https://worker.test/telegram/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("webhook rejects a missing secret before reading updates or touching the database", async () => {
  const response = await worker.fetch(request({ message: { chat: { type: "private" }, from: { id: OWNER }, text: "/approvals" } }, null), env(), {});
  assert.equal(response.status, 401);
  assert.equal(await response.text(), "Unauthorized");
});

test("webhook rejects an incorrect secret before touching the database", async () => {
  const response = await worker.fetch(request({ message: { chat: { type: "private" }, from: { id: OWNER }, text: "/approvals" } }, "wrong-secret"), env(), {});
  assert.equal(response.status, 401);
  assert.equal(await response.text(), "Unauthorized");
});

test("webhook ignores a non-owner private message even with a valid secret", async () => {
  const response = await worker.fetch(request({
    update_id: 101,
    message: { chat: { id: 777, type: "private" }, from: { id: "777" }, text: "/approve 2" },
  }), env(), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, ignored: true });
});

test("webhook ignores group messages even when sent by the configured owner", async () => {
  const response = await worker.fetch(request({
    update_id: 102,
    message: { chat: { id: -1001, type: "group" }, from: { id: OWNER }, text: "/approve 2" },
  }), env(), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, ignored: true });
});

test("webhook rejects malformed JSON after validating the secret", async () => {
  const malformed = new Request("https://worker.test/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": SECRET },
    body: "{",
  });
  const response = await worker.fetch(malformed, env(), {});
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: "invalid_json" });
});

test("health endpoint is read-only and does not require webhook credentials", async () => {
  const response = await worker.fetch(new Request("https://worker.test/health"), {
    DB: { prepare() { throw new Error("Health check must not touch the database"); } },
  }, {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "ai-chief");
});
