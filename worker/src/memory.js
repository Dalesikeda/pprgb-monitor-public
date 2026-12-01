const MEMORY_CATEGORIES = new Set([
  "preference",
  "project",
  "rule",
  "contact",
]);

const SENSITIVE_PATTERNS = [
  /api[_ -]?key/i,
  /bot[_ -]?token/i,
  /password|passwd|验证码|短信码|助记词|私钥|seed phrase|recovery phrase|secret key/i,
  /\\bsk-[A-Za-z0-9_-]{16,}\\b/i,
  /\\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\\b/i,
  /\\b\\d{7,12}:[A-Za-z0-9_-]{20,}\\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /\\bbearer\\s+[A-Za-z0-9._~+/-]{20,}/i,
];

function cleanText(value, maxLength = 2000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function isSafeMemoryContent(value) {
  const text = String(value ?? "");
  return !SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export async function ensureMemoryStore(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS user_memory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      memory_key TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'user',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (telegram_user_id, category, memory_key)
    )
  `).run();
  await env.DB.prepare(
    "CREATE INDEX IF NOT EXISTS idx_memory_items_user_updated ON user_memory_items(telegram_user_id, updated_at DESC)"
  ).run();
}

export async function listMemories(env, userId, limit = 50) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 100));
  const result = await env.DB.prepare(
    "SELECT id, category, memory_key, content, source, created_at, updated_at FROM user_memory_items WHERE telegram_user_id = ? ORDER BY updated_at DESC LIMIT ?"
  ).bind(String(userId), safeLimit).all();
  return result.results || [];
}

export async function upsertMemory(env, userId, category, key, content, source = "user") {
  const safeCategory = cleanText(category, 32);
  const safeKey = cleanText(key, 120);
  const safeContent = cleanText(content, 2000);
  const safeSource = source === "automatic" ? "automatic" : "user";

  if (!MEMORY_CATEGORIES.has(safeCategory)) throw new Error("Invalid memory category");
  if (!safeKey || !safeContent) throw new Error("Memory key and content are required");
  if (!isSafeMemoryContent(safeKey) || !isSafeMemoryContent(safeContent)) throw new Error("Sensitive information cannot be stored as memory");

  const now = Date.now();
  await env.DB.prepare(`
    INSERT INTO user_memory_items
      (telegram_user_id, category, memory_key, content, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(telegram_user_id, category, memory_key)
    DO UPDATE SET content = excluded.content, source = excluded.source, updated_at = excluded.updated_at
  `).bind(String(userId), safeCategory, safeKey, safeContent, safeSource, now, now).run();
}

export async function updateMemoryContent(env, userId, memoryId, content) {
  if (!/^\\d+$/.test(String(memoryId ?? ""))) return 0;
  const id = Number(memoryId);
  const safeContent = cleanText(content, 2000);
  if (!Number.isSafeInteger(id) || id <= 0 || !safeContent || !isSafeMemoryContent(safeContent)) return 0;
  const result = await env.DB.prepare(
    "UPDATE user_memory_items SET content = ?, source = 'user', updated_at = ? WHERE id = ? AND telegram_user_id = ?"
  ).bind(safeContent, Date.now(), id, String(userId)).run();
  return result.meta?.changes || 0;
}

export async function deleteMemory(env, userId, memoryId) {
  if (!/^\\d+$/.test(String(memoryId ?? ""))) return 0;
  const id = Number(memoryId);
  if (!Number.isSafeInteger(id) || id <= 0) return 0;
  const result = await env.DB.prepare(
    "DELETE FROM user_memory_items WHERE id = ? AND telegram_user_id = ?"
  ).bind(id, String(userId)).run();
  return result.meta?.changes || 0;
}

export async function deleteMemoriesByKeyword(env, userId, keyword) {
  const term = cleanText(keyword, 120);
  if (!term) return 0;
  const result = await env.DB.prepare(
    "DELETE FROM user_memory_items WHERE telegram_user_id = ? AND (instr(content, ?) > 0 OR instr(memory_key, ?) > 0)"
  ).bind(String(userId), term, term).run();
  return result.meta?.changes || 0;
}

export async function buildMemoryContext(env, userId, limit = 30) {
  const rows = await listMemories(env, userId, limit);
  if (!rows.length) return "";
  return "\n\n用户长期记忆（按类别整理；仅用于当前用户）：\n" +
    rows.map((row) => "- [" + row.category + "] " + row.memory_key + "：" + row.content).join("\n");
}
