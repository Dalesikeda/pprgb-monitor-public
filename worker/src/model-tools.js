import { createJarvisToolRegistry } from "./tools.js";
import { invokeTool } from "./tool-engine.js";

export function getModelToolDefinitions(registry) {
  return [...registry.values()]
    .filter((tool) => tool.permission === "read")
    .map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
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
    const result = await invokeTool(registry, name, args, context, {
      timeoutMs: 5000,
      log: async (event) => {
        console.log("Jarvis tool audit", {
          ...event,
          telegramUserId: String(context.telegramUserId),
        });
      },
    });
    messages.push({
      role: "tool",
      tool_call_id: id,
      content: JSON.stringify(result),
    });
  }
  return messages;
}

export function createModelToolContext(telegramUserId) {
  // Model-callable tools are read-only in v1. No model output can grant write access.
  return Object.freeze({ telegramUserId: String(telegramUserId), allowInternalWrite: false });
}

export function createModelToolRegistry(env) {
  return createJarvisToolRegistry(env);
}
