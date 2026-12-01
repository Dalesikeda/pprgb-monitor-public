-- Preview-only smoke test. Uses a reserved synthetic user ID and removes its row.
INSERT INTO user_memory_items
  (telegram_user_id, category, memory_key, content, source, created_at, updated_at)
VALUES
  ('__jarvis_preview_smoke_test__', 'preference', 'preview_db_smoke', 'write_ok', 'user', 1796148000000, 1796148000000)
ON CONFLICT(telegram_user_id, category, memory_key)
DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at;

SELECT
  CASE WHEN COUNT(*) = 1 AND MAX(content) = 'write_ok' THEN 'PASS: insert/read'
       ELSE 'FAIL: insert/read' END AS check_result
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

UPDATE user_memory_items
SET content = 'update_ok', updated_at = 1796148001000
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

SELECT
  CASE WHEN COUNT(*) = 1 AND MAX(content) = 'update_ok' THEN 'PASS: update/read'
       ELSE 'FAIL: update/read' END AS check_result
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

DELETE FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';

SELECT
  CASE WHEN COUNT(*) = 0 THEN 'PASS: delete'
       ELSE 'FAIL: delete' END AS check_result
FROM user_memory_items
WHERE telegram_user_id = '__jarvis_preview_smoke_test__'
  AND category = 'preference'
  AND memory_key = 'preview_db_smoke';
