import test from "node:test";
import assert from "node:assert/strict";
import { ensureAssistantTables, releaseProcessedUpdate } from "../src/index.js";
import {
  isSafeMemoryContent,
  upsertMemory,
  listMemories,
  updateMemoryContent,
  deleteMemory,
  deleteMemoriesByKeyword,
  buildMemoryContext,
} from "../src/memory.js";

function createDb() {
  const rows = [];
  let nextId = 1;
  return {
    rows,
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async run() {
          if (sql.includes("INSERT INTO user_memory_items")) {
            const [user, category, key, content, source, created, updated] = values;
            const existing = rows.find(r => r.telegram_user_id === user && r.category === category && r.memory_key === key);
            if (existing) Object.assign(existing, { content, source, updated_at: updated });
            else rows.push({ id: nextId++, telegram_user_id: user, category, memory_key: key, content, source, created_at: created, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE user_memory_items")) {
            const [content, updated, id, user] = values;
            const row = rows.find(r => r.id === id && r.telegram_user_id === user);
            if (!row) return { meta: { changes: 0 } };
            Object.assign(row, { content, source: "user", updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("DELETE FROM user_memory_items") && sql.includes("instr(content")) {
            const [user, term, keyTerm] = values;
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i--) {
              const row = rows[i];
              if (row.telegram_user_id === user && (row.content.includes(term) || row.memory_key.includes(keyTerm))) rows.splice(i, 1);
            }
            return { meta: { changes: before - rows.length } };
          }
          if (sql.includes("DELETE FROM user_memory_items")) {
            const [id, user] = values;
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i--) if (rows[i].id === id && rows[i].telegram_user_id === user) rows.splice(i, 1);
            return { meta: { changes: before - rows.length } };
          }
          return { meta: { changes: 0 } };
        },
        async all() {
          if (!sql.includes("SELECT") || !sql.includes("user_memory_items")) return { results: [] };
          const [user, limit] = values;
          return { results: rows.filter(r => r.telegram_user_id === user)
            .sort((a,b) => b.updated_at - a.updated_at).slice(0, limit)
            .map(({ telegram_user_id, ...row }) => row) };
        },
      };
      return statement;
    },
  };
}

test("rejects sensitive memory content and accepts ordinary preferences", () => {
  assert.equal(isSafeMemoryContent("偏好使用中文"), true);
  assert.equal(isSafeMemoryContent("我的 API_KEY 是 abc"), false);
  assert.equal(isSafeMemoryContent("短信验证码 123456"), false);
  assert.equal(isSafeMemoryContent("我的助记词是 ..."), false);
});

test("stores and lists memories with strict user isolation", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, "preference", "语言", "偏好中文");
  await upsertMemory(env, 202, "preference", "语言", "Prefer English");
  assert.equal((await listMemories(env, 101)).length, 1);
  assert.equal((await listMemories(env, 202)).length, 1);
  assert.equal((await listMemories(env, 303)).length, 0);
});

test("upsert updates an existing category/key instead of duplicating it", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, "project", "Jarvis", "正在开发");
  await upsertMemory(env, 101, "project", "Jarvis", "正在测试");
  const rows = await listMemories(env, 101);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].content, "正在测试");
});

test("edit and delete cannot affect another user's memory", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, "rule", "审批", "付款需要确认");
  const row = (await listMemories(env, 101))[0];
  assert.equal(await updateMemoryContent(env, 202, row.id, "无须审批"), 0);
  assert.equal((await listMemories(env, 101))[0].content, "付款需要确认");
  assert.equal(await deleteMemory(env, 202, row.id), 0);
  assert.equal((await listMemories(env, 101)).length, 1);
  assert.equal(await updateMemoryContent(env, 101, row.id, "所有付款需人工确认"), 1);
  assert.equal(await deleteMemory(env, 101, row.id), 1);
  assert.equal((await listMemories(env, 101)).length, 0);
});

test("keyword deletion and memory context are scoped to the owner", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, "project", "Jarvis", "长期维护");
  await upsertMemory(env, 202, "project", "Jarvis", "other user");
  const context = await buildMemoryContext(env, 101);
  assert.match(context, /长期维护/);
  assert.doesNotMatch(context, /other user/);
  assert.equal(await deleteMemoriesByKeyword(env, 101, "Jarvis"), 1);
  assert.equal((await listMemories(env, 202)).length, 1);
});


test("bootstraps every D1 table before webhook operations", async () => {
  const statements = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          bind() { return statement; },
          async run() { statements.push(sql); return { meta: { changes: 1 } }; },
        };
        return statement;
      },
    },
  };
  await ensureAssistantTables(env);
  for (const table of [
    "processed_updates",
    "conversation_messages",
    "tasks",
    "user_memories",
    "user_memory_items",
    "ai_usage_daily",
  ]) {
    assert.ok(
      statements.some(sql => sql.includes("CREATE TABLE IF NOT EXISTS " + table)),
      "missing table bootstrap: " + table,
    );
  }
  assert.ok(statements.some(sql => sql.includes("idx_tasks_user_updated")));
  assert.ok(statements.some(sql => sql.includes("idx_conversation_user_id")));
});

test("rejects common API, GitHub, Telegram, bearer and private-key credentials", () => {
  const secrets = [
    "sk-1234567890abcdefghijklmnop",
    "ghp_123456789012345678901234567890123456",
    "github_pat_123456789012345678901234567890",
    "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi",
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
    "-----BEGIN PRIVATE KEY-----",
  ];
  for (const value of secrets) {
    assert.equal(isSafeMemoryContent(value), false, "should reject: " + value.slice(0, 12));
  }
});

test("rejects malformed numeric memory IDs rather than coercing them", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, "preference", "语言", "偏好中文");
  const row = (await listMemories(env, 101))[0];
  assert.equal(await updateMemoryContent(env, 101, "1e0", "不应修改"), 0);
  assert.equal(await updateMemoryContent(env, 101, "0x1", "不应修改"), 0);
  assert.equal(await deleteMemory(env, 101, "1.0"), 0);
  assert.equal((await listMemories(env, 101))[0].content, "偏好中文");
});

test("trims and bounds memory fields and normalizes source values", async () => {
  const env = { DB: createDb() };
  await upsertMemory(env, 101, " preference ", "  language  ", "  Chinese  ", "unexpected");
  const [row] = await listMemories(env, 101);
  assert.equal(row.category, "preference");
  assert.equal(row.memory_key, "language");
  assert.equal(row.content, "Chinese");
  assert.equal(row.source, "user");
  await assert.rejects(
    () => upsertMemory(env, 101, "unknown", "key", "value"),
    /Invalid memory category/,
  );
});


test("releases a failed webhook update claim so it can be retried", async () => {
  let sql = "";
  let values = [];
  const env = { DB: { prepare(query) { sql = query; return { bind(...args) { values = args; return { async run() { return { meta: { changes: 1 } }; } }; } }; } } };
  await releaseProcessedUpdate(env, 987654321);
  assert.match(sql, /^DELETE FROM processed_updates WHERE update_id = \?$/);
  assert.deepEqual(values, [987654321]);
});
