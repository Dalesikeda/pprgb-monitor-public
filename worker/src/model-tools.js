import { createJarvisToolRegistry } from "./tools.js";
import { invokeTool } from "./tool-engine.js";
import { createApproval } from "./approval-store.js";

export function getModelToolDefinitions(registry) {
  return [...registry.values()]
    .filter((tool) => tool.permission === "read" || tool.permission === "internal_write")
    .map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.permission === "internal_write" ? "提出一项需要主人在 Telegram 中明确审批的操作请求；调用此工具不会直接执行操作。操作说明：" + tool.description : tool.description,
        parameters: tool.inputSchema,
      },
    }));
}

export async function executeModelToolCalls(registry, toolCalls, context, options = {}) {
  if (!Array.isArray(toolCalls) || toolCalls.length > 2) {
    return [{ role: "tool", tool_call_id: "invalid", content: JSON.stringify({ ok: false, error: "Too many or invalid tool calls" }) }];
  }

  const messages = [];
  for (const call of toolCalls) {
    const id = typeof call?.id === "string" ? call.id : "";
    const name = call?.function?.name;
    let args;
    try {
      args = typeof call?.function?.arguments === "string"
        ? JSON.parse(call.function.arguments)
        : call?.function?.arguments;
    } catch {
      args = null;
    }
    const tool = registry.get(name);
    let result;
    if (tool?.permission === "internal_write") {
      try {
        const approval = await createApproval(context.DB, {
          telegramUserId: context.telegramUserId,
          toolName: name,
          args,
          summary: name === "task_create"
            ? "创建任务：" + String(args?.title || "").slice(0, 180)
            : "更新任务 #" + String(args?.task_id || "?") + "：" + String(args?.action || ""),
        });
        result = { ok: true, approval_required: true, approval_id: approval.id, expires_at: approval.expiresAt, message: "操作尚未执行。请主人在 Telegram 使用 /approve " + approval.id + " 批准执行，或 /reject " + approval.id + " 拒绝。" };
      } catch (error) {
        result = { ok: false, code: "approval_request_failed", error: String(error?.message || "无法创建审批请求").slice(0, 200) };
      }
    } else {
      result = await invokeTool(registry, name, args, context, {
        timeoutMs: 5000,
        log: async (event) => {
          console.log("Jarvis tool audit", {
            ...event,
            telegramUserId: String(context.telegramUserId),
          });
        },
      });
    }
    messages.push({
      role: "tool",
      tool_call_id: id,
      content: JSON.stringify(result),
    });
  }
  return messages;
}

export function createModelToolContext(telegramUserId, DB) {
  // Model-callable tools are read-only in v1. No model output can grant write access.
  return Object.freeze({ telegramUserId: String(telegramUserId), allowInternalWrite: false, DB });
}

export function createModelToolRegistry(env) {
  return createJarvisToolRegistry(env);
}
