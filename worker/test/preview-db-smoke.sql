-- Preview-only smoke test. Uses a reserved synthetic user ID and removes its row.
-- Assertions use CHECK constraints so a failed read/write makes Wrangler exit non-zero.
CREATE TABLE IF NOT EXISTS __jarvis_preview_smoke_assertions (
  check_id TEXT PRIMARY KEY,
  passed INTEGER NOT NULL CHECK (passed = 1)
);
DELETE FROM __jarvis_preview_smoke_assertions;

INSERT INTO user_memory_items
  (telegram_user_id, category, memory_key, content, source, created_at, updated_at)
VALUES
  ('__jarvis_preview_smoke_test__', 'preference', 'preview_db_smoke', 'write_ok', 'user', 1796148000000, 1796148000000)
ON CONFLICT(telegram_user_id, category, memory_key)
DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at;

INSERT INTO __jarvis_preview_smoke_assertions (check_id, passed)
SELECT 'insert_read', CASE WHEN COUNT(*) = 1 AND MAX(content) = 'write_ok' THEN 1 ELSE 0 END
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

UPDATE user_memory_items
SET content = 'update_ok', updated_at = 1796148001000
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

INSERT INTO __jarvis_preview_smoke_assertions (check_id, passed)
SELECT 'update_read', CASE WHEN COUNT(*) = 1 AND MAX(content) = 'update_ok' THEN 1 ELSE 0 END
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

DELETE FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

INSERT INTO __jarvis_preview_smoke_assertions (check_id, passed)
SELECT 'delete', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

SELECT check_id, passed FROM __jarvis_preview_smoke_assertions ORDER BY check_id;
DROP TABLE __jarvis_preview_smoke_assertions;
