import test from "node:test";
import assert from "node:assert/strict";
import { resolveTaskTransition } from "../src/index.js";

test("task transitions follow the allowed lifecycle", () => {
  assert.deepEqual(resolveTaskTransition("pending", "task_start"), {
    status: "in_progress", result: undefined
  });
  assert.deepEqual(resolveTaskTransition("in_progress", "task_done", "已交付"), {
    status: "completed", result: "已交付"
  });
  assert.deepEqual(resolveTaskTransition("in_progress", "task_fail", "依赖不可用"), {
    status: "failed", result: "依赖不可用"
  });
  assert.deepEqual(resolveTaskTransition("completed", "task_reopen"), {
    status: "pending", result: null
  });
  assert.deepEqual(resolveTaskTransition("failed", "task_reopen"), {
    status: "pending", result: null
  });
});

test("task transitions reject invalid or repeated state changes", () => {
  assert.equal(resolveTaskTransition("pending", "task_done"), null);
  assert.equal(resolveTaskTransition("pending", "task_fail"), null);
  assert.equal(resolveTaskTransition("in_progress", "task_start"), null);
  assert.equal(resolveTaskTransition("completed", "task_done"), null);
  assert.equal(resolveTaskTransition("failed", "task_fail"), null);
  assert.equal(resolveTaskTransition("completed", "task_start"), null);
  assert.equal(resolveTaskTransition("pending", "unknown"), null);
});
