const STATUSES = new Set(["pending", "approved", "rejected", "expired", "executing", "executed", "failed"]);
const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;
const MAX_TTL_MS = 30 * 60 * 1000;
const DEFAULT_TTL_MS = 10 * 60 * 1000;

function ownerId(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    throw new Error("Authenticated Telegram owner is required");
  }
  return String(value);
}

function safeSnapshot(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Approval arguments must be a JSON object");
  }
  const json = JSON.stringify(args);
  if (typeof json !== "string" || json.length > 12000) {
    throw new Error("Approval arguments are invalid or too large");
  }
  return json;
}

export async function ensureApprovalTable(DB) {
  if (!DB) throw new Error("D1 database binding is required");
  await DB.prepare("CREATE TABLE IF NOT EXISTS tool_approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_user_id TEXT NOT NULL, tool_name TEXT NOT NULL, args_json TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','expired','executing','executed','failed')), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, decided_at INTEGER, result_json TEXT)").run();
  await DB.prepare("CREATE INDEX IF NOT EXISTS idx_tool_approvals_owner_status ON tool_approvals(telegram_user_id, status, created_at DESC)").run();
}

export async function createApproval(DB, input, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(input?.telegramUserId);
  if (!TOOL_NAME.test(input?.toolName || "")) throw new Error("Invalid approval tool name");
  if (typeof input?.summary !== "string" || !input.summary.trim() || input.summary.length > 500) {
    throw new Error("Approval summary is required and must be at most 500 characters");
  }
  const argsJson = safeSnapshot(input.args);
  const requestedTtl = Number(input.ttlMs);
  const ttlMs = Number.isFinite(requestedTtl) && requestedTtl > 0
    ? Math.min(requestedTtl, MAX_TTL_MS)
    : DEFAULT_TTL_MS;
  const expiresAt = now + ttlMs;
  const result = await DB.prepare(
    "INSERT INTO tool_approvals (telegram_user_id, tool_name, args_json, summary, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)"
  ).bind(userId, input.toolName, argsJson, input.summary.trim(), expiresAt, now, now).run();
  return { id: result.meta?.last_row_id, status: "pending", expiresAt };
}

async function expireIfNeeded(DB, userId, approvalId, now) {
  await DB.prepare(
    "UPDATE tool_approvals SET status = 'expired', updated_at = ? WHERE id = ? AND telegram_user_id = ? AND status IN ('pending','approved') AND expires_at <= ?"
  ).bind(now, approvalId, userId, now).run();
}

export async function getApproval(DB, telegramUserId, approvalId, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(telegramUserId);
  if (!Number.isSafeInteger(approvalId) || approvalId <= 0) return null;
  await expireIfNeeded(DB, userId, approvalId, now);
  const row = await DB.prepare(
    "SELECT id, telegram_user_id, tool_name, args_json, summary, status, expires_at, created_at, updated_at, decided_at, result_json FROM tool_approvals WHERE id = ? AND telegram_user_id = ?"
  ).bind(approvalId, userId).first();
  if (!row) return null;
  return { ...row, args: JSON.parse(row.args_json), result: row.result_json ? JSON.parse(row.result_json) : null };
}

export async function listPendingApprovals(DB, telegramUserId, limit = 10, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(telegramUserId);
  await DB.prepare(
    "UPDATE tool_approvals SET status = 'expired', updated_at = ? WHERE telegram_user_id = ? AND status IN ('pending','approved') AND expires_at <= ?"
  ).bind(now, userId, now).run();
  const boundedLimit = Math.max(1, Math.min(Number.isSafeInteger(limit) ? limit : 10, 20));
  // An execution that has not changed for two minutes is surfaced for manual
  // reconciliation. It is deliberately NOT reclaimed or re-executed: the
  // original worker may have completed the write before crashing.
  const staleCutoff = now - 2 * 60 * 1000;
  const rows = await DB.prepare(
    "SELECT id, tool_name, args_json, summary, status, expires_at, created_at, updated_at FROM tool_approvals WHERE telegram_user_id = ? AND (status IN ('pending','approved') OR (status = 'executing' AND updated_at <= ?)) ORDER BY created_at DESC LIMIT ?"
  ).bind(userId, staleCutoff, boundedLimit).all();
  return (rows.results || []).map((row) => ({
    ...row,
    args: JSON.parse(row.args_json),
  }));
}

export async function decideApproval(DB, input, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(input?.telegramUserId);
  const decision = input?.decision;
  if (!["approved", "rejected"].includes(decision)) throw new Error("Decision must be approved or rejected");
  if (!Number.isSafeInteger(input?.approvalId) || input.approvalId <= 0) return { changed: false, code: "not_found" };
  await expireIfNeeded(DB, userId, input.approvalId, now);
  const result = await DB.prepare(
    "UPDATE tool_approvals SET status = ?, updated_at = ?, decided_at = ? WHERE id = ? AND telegram_user_id = ? AND status = 'pending' AND expires_at > ?"
  ).bind(decision, now, now, input.approvalId, userId, now).run();
  if (result.meta?.changes) return { changed: true, status: decision };
  const current = await DB.prepare(
    "SELECT status FROM tool_approvals WHERE id = ? AND telegram_user_id = ?"
  ).bind(input.approvalId, userId).first();
  if (!current) return { changed: false, code: "not_found" };
  return { changed: false, code: current.status === "expired" ? "expired" : "already_decided", status: current.status };
}

export async function claimApprovedApproval(DB, telegramUserId, approvalId, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(telegramUserId);
  if (!Number.isSafeInteger(approvalId) || approvalId <= 0) return { claimed: false, code: "not_found" };
  await expireIfNeeded(DB, userId, approvalId, now);
  const result = await DB.prepare(
    "UPDATE tool_approvals SET status = 'executing', updated_at = ? WHERE id = ? AND telegram_user_id = ? AND status = 'approved' AND expires_at > ?"
  ).bind(now, approvalId, userId, now).run();
  if (!result.meta?.changes) {
    const row = await DB.prepare("SELECT status FROM tool_approvals WHERE id = ? AND telegram_user_id = ?")
      .bind(approvalId, userId).first();
    return { claimed: false, code: row ? "not_approved" : "not_found", status: row?.status };
  }
  const row = await DB.prepare(
    "SELECT id, tool_name, args_json, summary, expires_at FROM tool_approvals WHERE id = ? AND telegram_user_id = ? AND status = 'executing'"
  ).bind(approvalId, userId).first();
  if (!row) return { claimed: false, code: "not_found" };
  return { claimed: true, approval: { ...row, args: JSON.parse(row.args_json) } };
}

export async function finishApproval(DB, input, now = Date.now()) {
  await ensureApprovalTable(DB);
  const userId = ownerId(input?.telegramUserId);
  if (!Number.isSafeInteger(input?.approvalId) || input.approvalId <= 0) return { changed: false, code: "not_found" };
  if (!["executed", "failed"].includes(input?.status)) throw new Error("Final status must be executed or failed");
  let resultJson = null;
  if (input.result !== undefined) {
    resultJson = JSON.stringify(input.result);
    if (resultJson.length > 12000) throw new Error("Approval result is too large");
  }
  const result = await DB.prepare(
    "UPDATE tool_approvals SET status = ?, result_json = ?, updated_at = ? WHERE id = ? AND telegram_user_id = ? AND status = 'executing'"
  ).bind(input.status, resultJson, now, input.approvalId, userId).run();
  return result.meta?.changes
    ? { changed: true, status: input.status }
    : { changed: false, code: "not_executing" };
}

export const APPROVAL_STATUSES = Object.freeze([...STATUSES]);
