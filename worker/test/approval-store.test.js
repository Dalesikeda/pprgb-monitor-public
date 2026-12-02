import test from "node:test";
import assert from "node:assert/strict";
import { createApproval, decideApproval, claimApprovedApproval, finishApproval, getApproval, listPendingApprovals } from "../src/approval-store.js";

function fakeDb() {
  const rows = new Map();
  let nextId = 1;
  const calls = [];
  return {
    rows, calls,
    prepare(sql) {
      return {
        run: async () => ({ meta: { changes: 0 } }),
        bind(...values) {
          calls.push({ sql, values });
          return {
            run: async () => {
              if (sql.startsWith("INSERT INTO tool_approvals")) {
                const [owner, tool, args, summary, expires, created, updated] = values;
                const id = nextId++;
                rows.set(id, { id, telegram_user_id: owner, tool_name: tool, args_json: args, summary, status: "pending", expires_at: expires, created_at: created, updated_at: updated, decided_at: null, result_json: null });
                return { meta: { changes: 1, last_row_id: id } };
              }
              if (sql.startsWith("UPDATE tool_approvals")) {
                const [statusOrNow, ...rest] = values;
                if (sql.includes("status = 'expired'")) {
                  if (sql.includes("WHERE id = ?")) {
                    const [updated, id, owner, now] = values;
                    const row = rows.get(id);
                    if (row?.telegram_user_id === owner && ["pending", "approved"].includes(row.status) && row.expires_at <= now) {
                      row.status = "expired"; row.updated_at = updated; return { meta: { changes: 1 } };
                    }
                  } else {
                    const [updated, owner, now] = values;
                    let changes = 0;
                    for (const row of rows.values()) if (row.telegram_user_id === owner && ["pending", "approved"].includes(row.status) && row.expires_at <= now) { row.status = "expired"; row.updated_at = updated; changes++; }
                    return { meta: { changes } };
                  }
                  return { meta: { changes: 0 } };
                }
                if (sql.includes("result_json") && sql.includes("status = 'executing'")) {
                  const [status, result, updated, id, owner] = values;
                  const row = rows.get(id);
                  if (row?.telegram_user_id === owner && row.status === "executing") { row.status = status; row.result_json = result; row.updated_at = updated; return { meta: { changes: 1 } }; }
                  return { meta: { changes: 0 } };
                }
                if (sql.includes("status = ?")) {
                  const [status, updated, decided, id, owner, now] = values;
                  const row = rows.get(id);
                  if (row?.telegram_user_id === owner && row.status === "pending" && row.expires_at > now) {
                    row.status = status; row.updated_at = updated; row.decided_at = decided; return { meta: { changes: 1 } };
                  }
                  return { meta: { changes: 0 } };
                }
                if (sql.includes("status = 'executing'")) {
                  const [updated, id, owner, now] = values;
                  const row = rows.get(id);
                  if (row?.telegram_user_id === owner && row.status === "approved" && row.expires_at > now) { row.status = "executing"; row.updated_at = updated; return { meta: { changes: 1 } }; }
                }
                return { meta: { changes: 0 } };
              }
              return { meta: { changes: 0 } };
            },
            first: async () => {
              if (sql.includes("SELECT status")) {
                const [id, owner] = values; const row = rows.get(id);
                return row?.telegram_user_id === owner ? { status: row.status } : null;
              }
              const [id, owner] = values; const row = rows.get(id);
              return row?.telegram_user_id === owner ? { ...row } : null;
            },
            all: async () => {
              const [owner, staleCutoff] = values;
              return { results: [...rows.values()].filter(row =>
                row.telegram_user_id === owner &&
                (["pending", "approved"].includes(row.status) || (row.status === "executing" && row.updated_at <= staleCutoff))
              ) };
            },
          };
        },
      };
    },
  };
}

test("approval request stores an immutable owner-bound argument snapshot and expires", async () => {
  const DB = fakeDb();
  const args = { title: "Prepare report" };
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args, summary: "Create a task" }, 1000);
  args.title = "tampered after request";
  const loaded = await getApproval(DB, "11", created.id, 1001);
  assert.equal(loaded.args.title, "Prepare report");
  assert.equal(loaded.status, "pending");
  const expired = await getApproval(DB, "11", created.id, created.expiresAt);
  assert.equal(expired.status, "expired");
});

test("approval decisions are owner-scoped, one-time, and reject expired requests", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "x" }, summary: "Create task" }, 1000);
  assert.equal((await decideApproval(DB, { telegramUserId: 99, approvalId: created.id, decision: "approved" }, 1001)).code, "not_found");
  assert.deepEqual(await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1001), { changed: true, status: "approved" });
  assert.equal((await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "rejected" }, 1002)).code, "already_decided");
  const another = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "y" }, summary: "Create task" }, 1000);
  assert.equal((await decideApproval(DB, { telegramUserId: 11, approvalId: another.id, decision: "approved" }, another.expiresAt)).code, "expired");
});

test("approved request can be claimed only once and finalized only from executing", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "x" }, summary: "Create task" }, 1000);
  await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1001);
  const claimed = await claimApprovedApproval(DB, "11", created.id, 1002);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.approval.args.title, "x");
  assert.equal((await claimApprovedApproval(DB, "11", created.id, 1003)).claimed, false);
  assert.deepEqual(await finishApproval(DB, { telegramUserId: 11, approvalId: created.id, status: "executed", result: { task_id: 9 } }, 1004), { changed: true, status: "executed" });
  assert.equal((await finishApproval(DB, { telegramUserId: 11, approvalId: created.id, status: "failed" }, 1005)).code, "not_executing");
});

test("approval input rejects invalid names, non-object arguments, and oversized summaries", async () => {
  const DB = fakeDb();
  await assert.rejects(createApproval(DB, { telegramUserId: 1, toolName: "Bad Name", args: {}, summary: "x" }), /Invalid approval tool name/);
  await assert.rejects(createApproval(DB, { telegramUserId: 1, toolName: "task_create", args: [], summary: "x" }), /JSON object/);
  await assert.rejects(createApproval(DB, { telegramUserId: 1, toolName: "task_create", args: {}, summary: "x".repeat(501) }), /500 characters/);
});

test("pending list is scoped to owner and capped", async () => {
  const DB = fakeDb();
  await createApproval(DB, { telegramUserId: 1, toolName: "task_create", args: {}, summary: "one" }, 100);
  await createApproval(DB, { telegramUserId: 2, toolName: "task_create", args: {}, summary: "two" }, 100);
  const rows = await listPendingApprovals(DB, 1, 100, 101);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].telegram_user_id, "1");
  assert.deepEqual(rows[0].args, {});
});



test("approved but unclaimed requests remain visible and can be safely claimed", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "recover approved request" }, summary: "Create task" }, 1000);
  await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1001);

  const visible = await listPendingApprovals(DB, 11, 10, 1002);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].status, "approved");
  assert.deepEqual(visible[0].args, { title: "recover approved request" });

  const claimed = await claimApprovedApproval(DB, 11, created.id, 1003);
  assert.equal(claimed.claimed, true);
  assert.equal((await claimApprovedApproval(DB, 11, created.id, 1004)).claimed, false);
});

test("approved but unclaimed requests expire and disappear from the review list", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "expired approval" }, summary: "Create task" }, 1000);
  await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1001);

  const rows = await listPendingApprovals(DB, 11, 10, created.expiresAt);
  assert.equal(rows.length, 0);
  assert.equal(DB.rows.get(created.id).status, "expired");
});

test("stale executing approvals are surfaced for review but never auto-reclaimed", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "uncertain write" }, summary: "Create task" }, 1000);
  await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1001);
  await claimApprovedApproval(DB, "11", created.id, 1002);

  const tooSoon = await listPendingApprovals(DB, 11, 10, 120001);
  assert.equal(tooSoon.length, 0);

  const stale = await listPendingApprovals(DB, 11, 10, 122002);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].status, "executing");
  assert.deepEqual(stale[0].args, { title: "uncertain write" });

  const secondClaim = await claimApprovedApproval(DB, "11", created.id, 122003);
  assert.equal(secondClaim.claimed, false);
  assert.equal(DB.rows.get(created.id).status, "executing");
});


test("approval storage never creates or alters schema at runtime", async () => {
  const DB = fakeDb();
  const created = await createApproval(DB, { telegramUserId: 11, toolName: "task_create", args: { title: "migration guard" }, summary: "Create task" }, 1000);
  await listPendingApprovals(DB, 11, 10, 1001);
  await getApproval(DB, 11, created.id, 1002);
  await decideApproval(DB, { telegramUserId: 11, approvalId: created.id, decision: "approved" }, 1003);
  await claimApprovedApproval(DB, 11, created.id, 1004);
  await finishApproval(DB, { telegramUserId: 11, approvalId: created.id, status: "executed" }, 1005);
  assert.ok(DB.calls.length > 0);
  assert.equal(DB.calls.some(({ sql }) => /^\s*(CREATE|ALTER|DROP)\s/i.test(sql)), false);
});
