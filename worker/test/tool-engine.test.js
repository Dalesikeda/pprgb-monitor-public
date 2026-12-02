import test from "node:test";
import assert from "node:assert/strict";
import { createToolRegistry, invokeTool, registerTool, validateToolArguments } from "../src/tool-engine.js";

const schema = {
  type: "object",
  properties: { task_id: { type: "integer" }, note: { type: "string", maxLength: 80 } },
  required: ["task_id"],
  additionalProperties: false,
};

function tool(permission, execute = async (args) => ({ received: args })) {
  return { name: "task_lookup", description: "Look up a task", permission, inputSchema: schema, execute };
}

test("registry registers valid tools and rejects duplicates or invalid permissions", () => {
  const registry = createToolRegistry([tool("read")]);
  assert.equal(registry.size, 1);
  assert.throws(() => registerTool(registry, tool("read")), /already registered/);
  assert.throws(() => createToolRegistry([tool("superuser")]), /Invalid tool permission/);
});

test("argument validation rejects missing, wrong-type, extra, and oversized values", () => {
  assert.match(validateToolArguments({}, schema), /task_id is required/);
  assert.match(validateToolArguments({ task_id: "2" }, schema), /safe integer/);
  assert.match(validateToolArguments({ task_id: 2, extra: true }, schema), /not allowed/);
  assert.match(validateToolArguments({ task_id: 2, note: "x".repeat(81) }, schema), /too long/);
  assert.equal(validateToolArguments({ task_id: 2, note: "ok" }, schema), null);
});

test("read tools execute and produce a success audit record", async () => {
  const events = [];
  const registry = createToolRegistry([tool("read")]);
  const result = await invokeTool(registry, "task_lookup", { task_id: 2 }, {}, { log: async (event) => events.push(event) });
  assert.deepEqual(result, { ok: true, result: { received: { task_id: 2 } } });
  assert.equal(events[0].status, "success");
});

test("internal writes require an explicit engine grant", async () => {
  let calls = 0;
  const registry = createToolRegistry([tool("internal_write", async () => { calls += 1; return "changed"; })]);
  const blocked = await invokeTool(registry, "task_lookup", { task_id: 2 });
  assert.equal(blocked.code, "permission_denied");
  assert.equal(calls, 0);
  const allowed = await invokeTool(registry, "task_lookup", { task_id: 2 }, { allowInternalWrite: true });
  assert.equal(allowed.ok, true);
  assert.equal(calls, 1);
});

test("approval-required and forbidden tools never execute", async () => {
  let calls = 0;
  for (const permission of ["approval_required", "forbidden"]) {
    const registry = createToolRegistry([tool(permission, async () => { calls += 1; })]);
    const result = await invokeTool(registry, "task_lookup", { task_id: 2 });
    assert.equal(result.ok, false);
  }
  assert.equal(calls, 0);
});

test("unknown tools and invalid arguments fail closed", async () => {
  const registry = createToolRegistry([tool("read")]);
  assert.equal((await invokeTool(registry, "missing", {})).code, "unknown_tool");
  assert.equal((await invokeTool(registry, "task_lookup", { task_id: "bad" })).code, "invalid_arguments");
});

test("tool errors are captured in the audit log", async () => {
  const events = [];
  const registry = createToolRegistry([tool("read", async () => { throw new Error("simulated failure"); })]);
  const result = await invokeTool(registry, "task_lookup", { task_id: 2 }, {}, { log: async (event) => events.push(event) });
  assert.equal(result.code, "execution_failed");
  assert.equal(events[0].status, "failed");
});

test("tool execution has a bounded timeout", async () => {
  const registry = createToolRegistry([tool("read", () => new Promise(() => {}))]);
  const result = await invokeTool(registry, "task_lookup", { task_id: 2 }, {}, { timeoutMs: 5 });
  assert.equal(result.code, "execution_timeout");
  assert.match(result.error, /may still complete/);
});


test("audit callback failures do not turn a successful write into a reported failure", async () => {
  const registry = createToolRegistry([tool("internal_write", async () => ({ changed: true }))]);
  const result = await invokeTool(
    registry,
    "task_lookup",
    { task_id: 2 },
    { allowInternalWrite: true },
    { log: async () => { throw new Error("audit unavailable"); } },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, { changed: true });
});
