import test from "node:test";
import assert from "node:assert/strict";
import { createJarvisToolRegistry } from "../src/tools.js";

test("central registry exposes only the approved first-version task tools", () => {
  const DB = { prepare() { throw new Error("No database call expected during registration"); } };
  const registry = createJarvisToolRegistry({ DB });
  assert.deepEqual([...registry.keys()], ["task_list", "task_get", "task_create", "task_update_status"]);
  assert.equal(registry.get("task_list").permission, "read");
  assert.equal(registry.get("task_create").permission, "internal_write");
});
