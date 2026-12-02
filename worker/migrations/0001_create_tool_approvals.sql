-- 0001_create_tool_approvals.sql
-- Additive, forward-only schema change. This file is applied explicitly with
-- `wrangler d1 migrations apply`; the Worker must never create this table at runtime.

CREATE TABLE IF NOT EXISTS tool_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_user_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','expired','executing','executed','failed')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  decided_at INTEGER,
  result_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_tool_approvals_owner_status
  ON tool_approvals(telegram_user_id, status, created_at DESC);
