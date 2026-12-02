import test from "node:test";
import assert from "node:assert/strict";
import { createModelToolRegistry, getModelToolDefinitions, executeModelToolCalls, createModelToolContext } from "../src/model-tools.js";

function fakeDb() {
  const calls = [];
  let nextApprovalId = 1;
  const approvals = [];
  return {
    calls, approvals,
    prepare(sql) {
      return {
        run: async () => ({ meta: { changes: 0 } }),
        bind(...values) {
          calls.push({ sql, values });
          return {
            run: async () => {
              if (sql.startsWith("INSERT INTO tool_approvals")) {
                const id = nextApprovalId++;
                approvals.push({ id, values });
                return { meta: { changes: 1, last_row_id: id } };
              }
              return { meta: { changes: 0 } };
            },
            all: async () => ({ results: [{ id: 3, title: "Roadmap", status: "pending" }] }),
            first: async () => null,
          };
        },
      };
    },
  };
}

test("model receives read tools and write tools only as approval requests", () => {
  const registry = createModelToolRegistry({ DB: fakeDb() });
  const definitions = getModelToolDefinitions(registry);
  assert.deepEqual(definitions.map((tool) => tool.function.name), ["task_list", "task_get", "task_create", "task_update_status"]);
  assert.match(definitions.find(tool => tool.function.name === "task_create").function.description, /不会直接执行操作/);
  assert.ok(definitions.every((tool) => tool.type === "function"));
});

test("model tool calls execute with authenticated owner context and return tool messages", async () => {
  const DB = fakeDb();
  const registry = createModelToolRegistry({ DB });
  const calls = [{ id: "call-1", function: { name: "task_list", arguments: "{\"status\":\"all\"}" } }];
  const messages = await executeModelToolCalls(registry, calls, createModelToolContext(12345));
  assert.equal(messages[0].role, "tool");
  assert.equal(messages[0].tool_call_id, "call-1");
  assert.match(messages[0].content, /Roadmap/);
  assert.deepEqual(DB.calls[0].values, ["12345", 20]);
});

test("model cannot grant itself internal write access", () => {
  const context = createModelToolContext(12345);
  assert.equal(context.allowInternalWrite, false);
  assert.equal(Object.isFrozen(context), true);
});

test("model tool call batch is capped", async () => {
  const registry = createModelToolRegistry({ DB: fakeDb() });
  const messages = await executeModelToolCalls(registry, [{}, {}, {}], createModelToolContext(12345));
  assert.equal(messages[0].role, "tool");
  assert.match(messages[0].content, /Too many/);
});


test("model write intent creates a pending approval and never writes the task directly", async () => {
  const DB = fakeDb();
  const registry = createModelToolRegistry({ DB });
  const calls = [{ id: "write-1", function: { name: "task_create", arguments: JSON.stringify({ title: "Draft roadmap", description: "For review" }) } }];
  const messages = await executeModelToolCalls(registry, calls, createModelToolContext(12345, DB));
  assert.equal(DB.approvals.length, 1);
  assert.match(messages[0].content, /approval_required/);
  assert.match(messages[0].content, /approval_id/);
  assert.equal(DB.calls.some(call => call.sql.startsWith("INSERT INTO tasks")), false);
  assert.deepEqual(DB.approvals[0].values.slice(0, 4), ["12345", "task_create", JSON.stringify({ title: "Draft roadmap", description: "For review" }), "创建任务：Draft roadmap"]);
});

test("write intent fails closed when authenticated database context is absent", async () => {
  const registry = createModelToolRegistry({ DB: fakeDb() });
  const calls = [{ id: "write-2", function: { name: "task_create", arguments: JSON.stringify({ title: "Blocked" }) } }];
  const messages = await executeModelToolCalls(registry, calls, createModelToolContext(12345));
  assert.match(messages[0].content, /approval_request_failed/);
});
