import test from "node:test";
import assert from "node:assert/strict";
import { validatePlan, renderPlan, shouldUsePlannerRequest, parsePlannerResponse } from "../src/planner.js";

function sample(overrides = {}) {
  return {
    goal: "完成市场调研",
    steps: [
      { id: "research", title: "收集资料", description: "收集公开资料", depends_on: [], required_capabilities: ["web_search"], permission: "read", risk: "low", completion_criteria: "形成资料清单" },
      { id: "report", title: "整理报告", description: "汇总分析结果", depends_on: ["research"], required_capabilities: ["analysis"], permission: "read", risk: "low", completion_criteria: "报告完成" }
    ],
    completion_criteria: ["交付完整报告"],
    ...overrides
  };
}

test("validates and topologically orders a bounded plan", () => {
  const plan = validatePlan(sample());
  assert.deepEqual(plan.steps.map(step => step.id), ["research", "report"]);
  assert.equal(plan.plan_only, true);
  assert.equal(plan.execution_authorized, false);
});

test("rejects duplicate IDs", () => {
  const input = sample();
  input.steps[1].id = "research";
  assert.throws(() => validatePlan(input), /unique/);
});

test("rejects missing dependencies", () => {
  const input = sample();
  input.steps[1].depends_on = ["missing"];
  assert.throws(() => validatePlan(input), /missing dependency/);
});

test("rejects dependency cycles", () => {
  const input = sample();
  input.steps[0].depends_on = ["report"];
  assert.throws(() => validatePlan(input), /cycle/);
});

test("rejects more than five steps", () => {
  const input = sample();
  input.steps = Array.from({ length: 6 }, (_, i) => ({
    id: "step" + i, title: "步骤" + i, description: "说明",
    depends_on: [], completion_criteria: "完成"
  }));
  assert.throws(() => validatePlan(input), /1 to 5/);
});

test("rejects unknown tool names when registry names are supplied", () => {
  const input = sample();
  input.steps[0].tool_name = "send_money";
  assert.throws(() => validatePlan(input, { knownTools: new Set(["task_list"]) }), /unknown tool/);
});

test("requires approval marker for write permissions and rejects forbidden", () => {
  const input = sample();
  input.steps[0].permission = "internal_write";
  assert.throws(() => validatePlan(input), /require owner approval/);
  input.steps[0].approval_required = true;
  assert.equal(validatePlan(input).steps[0].approval_required, true);
  input.steps[0].permission = "forbidden";
  assert.throws(() => validatePlan(input), /forbidden/);
});

test("rendered plan explicitly states it has not executed", () => {
  const text = renderPlan(sample());
  assert.match(text, /尚未执行/);
  assert.match(text, /不会自动调用工具/);
});

test("requires a registry whenever a plan names a tool", () => {
  const input = sample();
  input.steps[0].tool_name = "task_list";
  assert.throws(() => validatePlan(input), /tool registry is required/);
});

test("checks planned tools against the actual registry and permission", () => {
  const input = sample();
  input.steps[0].tool_name = "task_create";
  input.steps[0].permission = "internal_write";
  input.steps[0].approval_required = true;
  const registry = new Map([
    ["task_create", { permission: "internal_write" }],
  ]);
  assert.equal(validatePlan(input, { toolRegistry: registry }).steps[0].approval_required, true);
  assert.throws(() => validatePlan(input, { toolRegistry: new Map() }), /unknown tool/);
  assert.throws(() => validatePlan(input, { toolRegistry: new Map([
    ["task_create", { permission: "forbidden" }],
  ]) }), /forbidden tool/);
});

test("rejects a model permission that conflicts with the registered tool", () => {
  const input = sample();
  input.steps[0].tool_name = "task_create";
  input.steps[0].permission = "read";
  input.steps[0].approval_required = true;
  const registry = new Map([
    ["task_create", { permission: "internal_write" }],
  ]);
  assert.throws(() => validatePlan(input, { toolRegistry: registry }), /permission does not match/);
});

test("planner mode only activates for explicit planning requests", () => {
  assert.equal(shouldUsePlannerRequest("帮我制定计划：完成市场调研"), true);
  assert.equal(shouldUsePlannerRequest("你好，介绍一下自己"), false);
  assert.equal(shouldUsePlannerRequest("帮我规划一下这个项目".repeat(500)), false);
});

test("parses fenced planner JSON and validates tool names against registry", () => {
  const registry = new Map([
    ["task_list", { permission: "read" }],
  ]);
  const payload = {
    goal: "查看任务",
    assumptions: [],
    completion_criteria: ["返回任务列表"],
    steps: [{
      id: "list_tasks", title: "读取任务", description: "只读取当前用户任务",
      depends_on: [], required_capabilities: ["task_read"], tool_name: "task_list",
      permission: "read", approval_required: false, risk: "low",
      completion_criteria: "任务列表已读取",
    }],
  };
  const plan = parsePlannerResponse("```json\\n" + JSON.stringify(payload) + "\\n```", registry);
  assert.equal(plan.plan_only, true);
  assert.equal(plan.execution_authorized, false);
  assert.throws(() => parsePlannerResponse(JSON.stringify(payload), new Map()), /unknown tool/);
  assert.throws(() => parsePlannerResponse("not json", registry));
});

test("renders a normalized plan containing registered tools", () => {
  const registry = new Map([
    ["task_list", { permission: "read" }],
  ]);
  const payload = {
    goal: "查看任务",
    assumptions: [],
    completion_criteria: ["返回任务列表"],
    steps: [{
      id: "list_tasks", title: "读取任务", description: "只读取当前用户任务",
      depends_on: [], required_capabilities: ["task_read"], tool_name: "task_list",
      permission: "read", approval_required: false, risk: "low",
      completion_criteria: "任务列表已读取",
    }],
  };
  const validated = validatePlan(payload, { toolRegistry: registry });
  assert.match(renderPlan(validated, { toolRegistry: registry }), /尚未执行/);
});
