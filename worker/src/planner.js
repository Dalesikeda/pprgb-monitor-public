const MAX_STEPS = 5;
const MAX_DEPENDENCIES = 2;
const ID_PATTERN = /^[a-z][a-z0-9_-]{0,23}$/;
const ALLOWED_RISKS = new Set(["low", "medium", "high"]);
const ALLOWED_PERMISSIONS = new Set(["read", "internal_write", "approval_required", "forbidden"]);

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value, field, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(field + " must be a non-empty string of at most " + max + " characters");
  }
  return value.trim();
}

/**
 * Validate and normalize untrusted model-generated planning JSON.
 * This function is pure: it never accesses tools, storage, network, or user data.
 */
export function validatePlan(input, options = {}) {
  if (!plainObject(input)) throw new Error("plan must be a JSON object");
  const goal = boundedText(input.goal, "goal", 500);
  const completionCriteria = input.completion_criteria;
  if (!Array.isArray(completionCriteria) || completionCriteria.length < 1 || completionCriteria.length > 5) {
    throw new Error("completion_criteria must contain 1 to 5 items");
  }
  const criteria = completionCriteria.map((item, index) => boundedText(item, "completion_criteria[" + index + "]", 240));
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > MAX_STEPS) {
    throw new Error("steps must contain 1 to " + MAX_STEPS + " items");
  }

  const knownTools = options.knownTools instanceof Set ? options.knownTools : null;
  const toolRegistry = options.toolRegistry instanceof Map ? options.toolRegistry : null;
  const ids = new Set();
  const steps = input.steps.map((step, index) => {
    if (!plainObject(step)) throw new Error("steps[" + index + "] must be an object");
    const id = step.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id) || ids.has(id)) {
      throw new Error("step IDs must be unique and use lowercase letters, numbers, _ or -");
    }
    ids.add(id);
    const dependencies = step.depends_on === undefined ? [] : step.depends_on;
    if (!Array.isArray(dependencies) || dependencies.length > MAX_DEPENDENCIES ||
        dependencies.some(dep => typeof dep !== "string")) {
      throw new Error("step " + id + " has invalid dependencies");
    }
    const capabilities = step.required_capabilities === undefined ? [] : step.required_capabilities;
    if (!Array.isArray(capabilities) || capabilities.length > 5 ||
        capabilities.some(item => typeof item !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(item))) {
      throw new Error("step " + id + " has invalid required_capabilities");
    }
    const risk = step.risk || "low";
    if (!ALLOWED_RISKS.has(risk)) throw new Error("step " + id + " has an invalid risk");
    const permission = step.permission || "read";
    if (!ALLOWED_PERMISSIONS.has(permission)) throw new Error("step " + id + " has an invalid permission");
    let toolName = null;
    if (step.tool_name !== undefined && step.tool_name !== null) {
      if (typeof step.tool_name !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(step.tool_name)) {
        throw new Error("step " + id + " has an invalid tool_name");
      }
      if (!knownTools && !toolRegistry) throw new Error("a tool registry is required when a step names a tool");
      if (knownTools && !knownTools.has(step.tool_name)) throw new Error("step " + id + " references an unknown tool");
      if (toolRegistry) {
        const registered = toolRegistry.get(step.tool_name);
        if (!registered) throw new Error("step " + id + " references an unknown tool");
        if (registered.permission === "forbidden") throw new Error("step " + id + " references a forbidden tool");
        if (step.permission && step.permission !== registered.permission && !(registered.permission === "internal_write" && step.permission === "approval_required")) {
          throw new Error("step " + id + " permission does not match the tool registry");
        }
      }
      toolName = step.tool_name;
    }
    if (permission === "forbidden") throw new Error("step " + id + " requests a forbidden permission");
    if (toolRegistry && toolName) {
      const registered = toolRegistry.get(toolName);
      if (registered.permission === "internal_write" && step.approval_required !== true) {
        throw new Error("step " + id + " must explicitly require owner approval for writes");
      }
    }
    if (permission !== "read" && step.approval_required !== true) {
      throw new Error("step " + id + " must explicitly require owner approval for writes");
    }
    return {
      id,
      title: boundedText(step.title, "steps[" + index + "].title", 160),
      description: boundedText(step.description, "steps[" + index + "].description", 500),
      depends_on: [...dependencies],
      required_capabilities: [...capabilities],
      tool_name: toolName,
      permission,
      approval_required: permission !== "read" || step.approval_required === true,
      risk,
      completion_criteria: boundedText(step.completion_criteria, "steps[" + index + "].completion_criteria", 240),
    };
  });

  const byId = new Map(steps.map(step => [step.id, step]));
  for (const step of steps) {
    if (step.depends_on.includes(step.id)) throw new Error("step " + step.id + " cannot depend on itself");
    if (new Set(step.depends_on).size !== step.depends_on.length) throw new Error("step " + step.id + " has duplicate dependencies");
    for (const dependency of step.depends_on) {
      if (!byId.has(dependency)) throw new Error("step " + step.id + " references a missing dependency");
    }
  }

  // Stable topological ordering; reject cycles and forward dependencies that cannot be resolved.
  const ordered = [];
  const remaining = new Map(steps.map(step => [step.id, step]));
  while (remaining.size) {
    const ready = steps.filter(step => remaining.has(step.id) && step.depends_on.every(dep => !remaining.has(dep)));
    if (!ready.length) throw new Error("plan contains a dependency cycle");
    for (const step of ready) {
      ordered.push(step);
      remaining.delete(step.id);
    }
  }
  return Object.freeze({
    goal,
    assumptions: Array.isArray(input.assumptions)
      ? input.assumptions.slice(0, 5).map((item, i) => boundedText(item, "assumptions[" + i + "]", 240))
      : [],
    steps: ordered.map(step => Object.freeze(step)),
    completion_criteria: criteria,
    execution_authorized: false,
    plan_only: true,
  });
}

export function renderPlan(plan, options = {}) {
  const validated = validatePlan(plan, options);
  const lines = ["执行计划（仅供确认，尚未执行）", "目标：" + validated.goal, ""];
  for (let index = 0; index < validated.steps.length; index += 1) {
    const step = validated.steps[index];
    const dependencyText = step.depends_on.length ? "；依赖：" + step.depends_on.join("、") : "";
    const approvalText = step.approval_required ? "；需要主人审批" : "；只读步骤";
    lines.push((index + 1) + ". " + step.title + "（" + step.id + "）");
    lines.push("   " + step.description + dependencyText + approvalText + "；风险：" + step.risk);
  }
  lines.push("", "完成标准：", ...validated.completion_criteria.map(item => "• " + item));
  if (validated.assumptions.length) lines.push("", "假设：", ...validated.assumptions.map(item => "• " + item));
  lines.push("", "注意：此计划不会自动调用工具或修改数据；执行阶段需另行确认，并继续遵守工具权限与审批流程。");
  return lines.join("\n");
}

export const PLANNER_LIMITS = Object.freeze({ maxSteps: MAX_STEPS, maxDependenciesPerStep: MAX_DEPENDENCIES });


export function shouldUsePlannerRequest(text) {
  if (typeof text !== "string" || text.length > 3000) return false;
  return /(?:帮我规划|规划一下|制定计划|执行计划|拆解目标|分解任务|拆分步骤|制定路线图|制定执行方案|安排实施步骤)/.test(text);
}

export function parsePlannerResponse(raw, toolRegistry) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("planner response is empty");
  const unfenced = raw.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("planner response did not contain a JSON object");
  const parsed = JSON.parse(unfenced.slice(start, end + 1));
  return validatePlan(parsed, { toolRegistry });
}
