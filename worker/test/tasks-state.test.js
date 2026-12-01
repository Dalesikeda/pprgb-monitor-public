import test from "node:test";
import assert from "node:assert/strict";
import { resolveTaskTransition, withTimeout, cleanupProcessedUpdates } from "../src/index.js";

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


test("withTimeout returns a result before its deadline", async () => {
  assert.equal(await withTimeout(Promise.resolve("ok"), 50), "ok");
});

test("withTimeout rejects a stalled operation with a clear timeout error", async () => {
  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 10, "mock operation timed out"),
    /mock operation timed out/,
  );
});


test("cleanupProcessedUpdates deletes only claims older than the seven-day retention window", async () => {
  const now = 1_800_000_000_000;
  let capturedSql = "";
  let capturedCutoff;
  const env = {
    DB: {
      prepare(sql) {
        capturedSql = sql;
        return {
          bind(value) {
            capturedCutoff = value;
            return { async run() { return { meta: { changes: 3 } }; } };
          },
        };
      },
    },
  };

  assert.equal(await cleanupProcessedUpdates(env, now), 3);
  assert.match(capturedSql, /DELETE FROM processed_updates WHERE created_at < \\?/);
  assert.equal(capturedCutoff, now - 7 * 24 * 60 * 60 * 1000);
});

test("cleanupProcessedUpdates reports zero when no expired claims are removed", async () => {
  const env = {
    DB: {
      prepare() {
        return { bind() { return { async run() { return { meta: { changes: 0 } }; } }; } };
      },
    },
  };
  assert.equal(await cleanupProcessedUpdates(env, 1_800_000_000_000), 0);
});
