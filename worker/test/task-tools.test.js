import test from "node:test";
import assert from "node:assert/strict";
import { createTaskTools } from "../src/task-tools.js";
import { createToolRegistry, invokeTool } from "../src/tool-engine.js";

function fakeDb({ first = null, all = { results: [] }, run = { meta: { changes: 1, last_row_id: 17 } } } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            first: async () => first,
            all: async () => all,
            run: async () => run,
          };
        },
      };
    },
  };
}

test("task tools are registered with read and internal-write permissions", () => {
  const tools = createTaskTools({ DB: fakeDb() });
  assert.deepEqual(tools.map((tool) => tool.name), ["task_list", "task_get", "task_create", "task_update_status"]);
  assert.deepEqual(tools.map((tool) => tool.permission), ["read", "read", "internal_write", "internal_write"]);
});

test("task reads are always scoped to the authenticated Telegram owner", async () => {
  const DB = fakeDb({ first: { id: 8, title: "private task", status: "pending" } });
  const registry = createToolRegistry(createTaskTools({ DB }));
  const result = await invokeTool(registry, "task_get", { task_id: 8 }, { telegramUserId: 12345 });
  assert.equal(result.ok, true);
  assert.deepEqual(DB.calls[0].values, [8, "12345"]);
  assert.match(DB.calls[0].sql, /telegram_user_id = \\?/);
});

test("task creation is blocked unless internal-write permission is explicitly granted", async () => {
  const DB = fakeDb();
  const registry = createToolRegistry(createTaskTools({ DB }));
  const blocked = await invokeTool(registry, "task_create", { title: "new task" }, { telegramUserId: 12345 });
  assert.equal(blocked.code, "permission_denied");
  assert.equal(DB.calls.length, 0);
  const created = await invokeTool(registry, "task_create", { title: "new task" }, { telegramUserId: 12345, allowInternalWrite: true });
  assert.equal(created.ok, true);
  assert.equal(created.result.task_id, 17);
  assert.deepEqual(DB.calls[0].values.slice(0, 3), ["12345", "new task", ""]);
});

test("task status transitions use owner-scoped compare-and-set updates", async () => {
  const DB = fakeDb({ first: { id: 8, status: "pending" } });
  const registry = createToolRegistry(createTaskTools({ DB }));
  const result = await invokeTool(registry, "task_update_status", { task_id: 8, action: "start" }, { telegramUserId: 12345, allowInternalWrite: true });
  assert.equal(result.ok, true);
  assert.equal(result.result.status, "in_progress");
  assert.deepEqual(DB.calls[1].values.slice(2), [8, "12345", "pending"]);
  assert.match(DB.calls[1].sql, /AND status = \\?/);
});

test("task tools reject missing authenticated owner context", async () => {
  const registry = createToolRegistry(createTaskTools({ DB: fakeDb() }));
  const result = await invokeTool(registry, "task_list", {});
  assert.equal(result.ok, false);
  assert.equal(result.code, "execution_failed");
});
