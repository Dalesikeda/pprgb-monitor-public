const TASK_STATUSES = ["pending", "in_progress", "completed", "failed"];

function ownerId(context) {
  const id = context?.telegramUserId;
  if (id === undefined || id === null || String(id).trim() === "") {
    throw new Error("Authenticated Telegram owner context is required");
  }
  return String(id);
}

function parseTransition(currentStatus, action, note = "") {
  const rules = {
    start: { from: ["pending"], status: "in_progress", result: undefined },
    complete: { from: ["in_progress"], status: "completed", result: note.trim() || "用户标记为已完成（未提供结果说明）" },
    fail: { from: ["in_progress"], status: "failed", result: note.trim() || "用户标记为失败（未提供原因）" },
    reopen: { from: ["completed", "failed"], status: "pending", result: null },
  };
  const rule = rules[action];
  return rule && rule.from.includes(currentStatus) ? { status: rule.status, result: rule.result } : null;
}

export function createTaskTools(env) {
  if (!env?.DB) throw new Error("D1 database binding is required");

  return [
    {
      name: "task_list",
      description: "List the authenticated owner's tasks, optionally filtered by status.",
      permission: "read",
      inputSchema: {
        type: "object",
        properties: { status: { type: "string", enum: ["all", ...TASK_STATUSES] }, limit: { type: "integer" } },
        additionalProperties: false,
      },
      execute: async (args, context) => {
        const userId = ownerId(context);
        const limit = Math.max(1, Math.min(args.limit ?? 20, 30));
        const status = args.status ?? "all";
        const query = status === "all"
          ? "SELECT id, title, description, status, result, created_at, updated_at FROM tasks WHERE telegram_user_id = ? ORDER BY updated_at DESC LIMIT ?"
          : "SELECT id, title, description, status, result, created_at, updated_at FROM tasks WHERE telegram_user_id = ? AND status = ? ORDER BY updated_at DESC LIMIT ?";
        const statement = env.DB.prepare(query);
        const rows = status === "all"
          ? await statement.bind(userId, limit).all()
          : await statement.bind(userId, status, limit).all();
        return { tasks: rows.results || [], count: (rows.results || []).length };
      },
    },
    {
      name: "task_get",
      description: "Get one task belonging to the authenticated owner.",
      permission: "read",
      inputSchema: {
        type: "object",
        properties: { task_id: { type: "integer" } },
        required: ["task_id"],
        additionalProperties: false,
      },
      execute: async (args, context) => {
        const userId = ownerId(context);
        const task = await env.DB.prepare(
          "SELECT id, title, description, status, result, created_at, updated_at FROM tasks WHERE id = ? AND telegram_user_id = ?"
        ).bind(args.task_id, userId).first();
        return task ? { found: true, task } : { found: false, task: null };
      },
    },
    {
      name: "task_create",
      description: "Create a task for the authenticated owner.",
      permission: "internal_write",
      inputSchema: {
        type: "object",
        properties: { title: { type: "string", maxLength: 300 }, description: { type: "string", maxLength: 4000 } },
        required: ["title"],
        additionalProperties: false,
      },
      execute: async (args, context) => {
        const userId = ownerId(context);
        const title = args.title.trim();
        if (!title) throw new Error("Task title cannot be empty");
        const now = Date.now();
        const result = await env.DB.prepare(
          "INSERT INTO tasks (telegram_user_id, title, description, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)"
        ).bind(userId, title, (args.description || "").trim(), now, now).run();
        return { created: true, task_id: result.meta?.last_row_id, status: "pending" };
      },
    },
    {
      name: "task_update_status",
      description: "Apply an allowed task status transition for the authenticated owner.",
      permission: "internal_write",
      inputSchema: {
        type: "object",
        properties: {
          task_id: { type: "integer" },
          action: { type: "string", enum: ["start", "complete", "fail", "reopen"] },
          note: { type: "string", maxLength: 4000 },
        },
        required: ["task_id", "action"],
        additionalProperties: false,
      },
      execute: async (args, context) => {
        const userId = ownerId(context);
        const task = await env.DB.prepare(
          "SELECT id, status FROM tasks WHERE id = ? AND telegram_user_id = ?"
        ).bind(args.task_id, userId).first();
        if (!task) return { updated: false, code: "not_found" };
        const transition = parseTransition(task.status, args.action, args.note || "");
        if (!transition) return { updated: false, code: "invalid_transition", current_status: task.status };
        const now = Date.now();
        const update = transition.result === undefined
          ? await env.DB.prepare("UPDATE tasks SET status = ?, updated_at = ? WHERE id = ? AND telegram_user_id = ? AND status = ?")
              .bind(transition.status, now, args.task_id, userId, task.status).run()
          : await env.DB.prepare("UPDATE tasks SET status = ?, result = ?, updated_at = ? WHERE id = ? AND telegram_user_id = ? AND status = ?")
              .bind(transition.status, transition.result, now, args.task_id, userId, task.status).run();
        if (!update.meta?.changes) return { updated: false, code: "conflict" };
        return { updated: true, task_id: args.task_id, previous_status: task.status, status: transition.status, result: transition.result ?? null };
      },
    },
  ];
}
