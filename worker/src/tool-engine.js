const TOOL_PERMISSIONS = new Set(["read", "internal_write", "approval_required", "forbidden"]);
const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateValue(value, schema, path) {
  if (!schema || typeof schema !== "object") return null;
  const type = schema.type;
  if (type === "string" && typeof value !== "string") return path + " must be a string";
  if (type === "number" && (typeof value !== "number" || !Number.isFinite(value))) return path + " must be a finite number";
  if (type === "integer" && !Number.isSafeInteger(value)) return path + " must be a safe integer";
  if (type === "boolean" && typeof value !== "boolean") return path + " must be a boolean";
  if (type === "object") {
    if (!isPlainObject(value)) return path + " must be an object";
    const properties = schema.properties || {};
    for (const key of schema.required || []) if (!Object.hasOwn(value, key)) return path + "." + key + " is required";
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!Object.hasOwn(properties, key)) return path + "." + key + " is not allowed";
    }
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) {
        const error = validateValue(value[key], child, path + "." + key);
        if (error) return error;
      }
    }
  }
  if (type === "array") {
    if (!Array.isArray(value)) return path + " must be an array";
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) return path + " has too many items";
    if (schema.items) for (let i = 0; i < value.length; i += 1) {
      const error = validateValue(value[i], schema.items, path + "[" + i + "]");
      if (error) return error;
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return path + " has an unsupported value";
  if (typeof value === "string" && Number.isInteger(schema.maxLength) && value.length > schema.maxLength) return path + " is too long";
  return null;
}

export function validateToolArguments(args, schema) {
  if (!isPlainObject(args)) return "arguments must be a JSON object";
  return validateValue(args, schema || { type: "object", properties: {}, additionalProperties: false }, "arguments");
}

export function createToolRegistry(definitions = []) {
  const registry = new Map();
  for (const definition of definitions) registerTool(registry, definition);
  return registry;
}

export function registerTool(registry, definition) {
  if (!(registry instanceof Map)) throw new Error("A Map registry is required");
  if (!definition || !TOOL_NAME.test(definition.name || "")) throw new Error("Invalid tool name");
  if (registry.has(definition.name)) throw new Error("Tool already registered: " + definition.name);
  if (typeof definition.description !== "string" || !definition.description.trim()) throw new Error("Tool description is required");
  if (!TOOL_PERMISSIONS.has(definition.permission)) throw new Error("Invalid tool permission");
  if (typeof definition.execute !== "function") throw new Error("Tool execute function is required");
  if (!definition.inputSchema || definition.inputSchema.type !== "object") throw new Error("Tool inputSchema must describe an object");
  registry.set(definition.name, Object.freeze({ ...definition }));
  return registry;
}

export async function invokeTool(registry, name, args, context = {}, options = {}) {
  const startedAt = Date.now();
  const tool = registry instanceof Map ? registry.get(name) : null;
  const log = typeof options.log === "function" ? options.log : async () => {};
  const audit = async (event) => {
    try {
      await log(event);
    } catch (error) {
      // Audit logging must never turn a completed side effect into a reported tool failure.
      console.error("Jarvis tool audit callback failed:", error?.message || "unknown");
    }
  };
  const timeoutMs = Math.max(1, Math.min(Number(options.timeoutMs) || 10000, 30000));
  if (!tool) return { ok: false, code: "unknown_tool", error: "Unknown tool" };
  const argumentError = validateToolArguments(args, tool.inputSchema);
  if (argumentError) return { ok: false, code: "invalid_arguments", error: argumentError };
  if (tool.permission === "forbidden") {
    await audit({ tool: name, permission: tool.permission, status: "blocked", durationMs: Date.now() - startedAt });
    return { ok: false, code: "forbidden", error: "This operation is not permitted" };
  }
  if (tool.permission === "approval_required") {
    await audit({ tool: name, permission: tool.permission, status: "approval_required", durationMs: Date.now() - startedAt });
    return { ok: false, code: "approval_required", error: "Explicit owner approval is required before execution" };
  }
  if (tool.permission === "internal_write" && context.allowInternalWrite !== true) {
    await audit({ tool: name, permission: tool.permission, status: "blocked", durationMs: Date.now() - startedAt });
    return { ok: false, code: "permission_denied", error: "Internal write permission is not granted" };
  }
  let timeoutId;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => tool.execute(args, context)),
      new Promise((_, reject) => { timeoutId = setTimeout(() => { const error = new Error("Tool execution timed out; the operation may still complete"); error.name = "ToolTimeoutError"; reject(error); }, timeoutMs); }),
    ]);
    await audit({ tool: name, permission: tool.permission, status: "success", durationMs: Date.now() - startedAt });
    return { ok: true, result };
  } catch (error) {
    await audit({ tool: name, permission: tool.permission, status: error?.name === "ToolTimeoutError" ? "timeout" : "failed", durationMs: Date.now() - startedAt, error: String(error?.message || "unknown").slice(0, 200) });
    return {
      ok: false,
      code: error?.name === "ToolTimeoutError" ? "execution_timeout" : "execution_failed",
      error: String(error?.message || "Tool execution failed").slice(0, 200),
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export const TOOL_PERMISSION_LEVELS = Object.freeze({
  read: "Read-only operation",
  internal_write: "Internal state change requiring explicit engine grant",
  approval_required: "Must be approved by the owner before execution",
  forbidden: "Never executable by this engine",
});
