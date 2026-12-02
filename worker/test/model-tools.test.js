import test from "node:test";
import assert from "node:assert/strict";
import { createModelToolRegistry, getModelToolDefinitions, executeModelToolCalls, createModelToolContext } from "../src/model-tools.js";

function fakeDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return { all: async () => ({ results: [{ id: 3, title: "Roadmap", status: "pending" }] }), first: async () => null };
        },
      };
    },
  };
}

test("model receives only read-only task tools", () => {
  const registry = createModelToolRegistry({ DB: fakeDb() });
  const definitions = getModelToolDefinitions(registry);
  assert.deepEqual(definitions.map((tool) => tool.function.name), ["task_list", "task_get"]);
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
