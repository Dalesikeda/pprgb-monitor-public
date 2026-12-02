import test from "node:test";
import assert from "node:assert/strict";
import { buildApprovalConfirmation } from "../src/approval-response.js";

test("formats a persisted task approval without requiring another model response", () => {
  const calls = [{ function: { name: "task_create", arguments: JSON.stringify({ title: "自然语言回复故障排查" }) } }];
  const messages = [{ content: JSON.stringify({ ok: true, approval_required: true, approval_id: 7 }) }];
  assert.equal(buildApprovalConfirmation(calls, messages),
    "已提交审批 #7：创建任务「自然语言回复故障排查」。\n操作尚未执行。\n批准并执行：/approve 7\n拒绝：/reject 7");
});

test("does not claim an approval was created when persistence failed", () => {
  const calls = [{ function: { name: "task_create", arguments: "{\"title\":\"Blocked\"}" } }];
  const messages = [{ content: JSON.stringify({ ok: false, code: "approval_request_failed" }) }];
  assert.equal(buildApprovalConfirmation(calls, messages), null);
});

test("ignores malformed results and invalid approval identifiers", () => {
  const calls = [{ function: { name: "task_create", arguments: "{}" } }];
  assert.equal(buildApprovalConfirmation(calls, [{ content: "not-json" }]), null);
  assert.equal(buildApprovalConfirmation(calls, [{ content: JSON.stringify({ ok: true, approval_required: true, approval_id: 0 }) }]), null);
});
