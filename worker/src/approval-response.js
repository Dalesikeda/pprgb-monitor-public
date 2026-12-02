export function buildApprovalConfirmation(toolCalls, toolMessages) {
  if (!Array.isArray(toolCalls) || !Array.isArray(toolMessages)) return null;
  const confirmations = [];
  for (let index = 0; index < Math.min(toolCalls.length, toolMessages.length); index += 1) {
    let result;
    try {
      result = JSON.parse(toolMessages[index]?.content || "null");
    } catch {
      continue;
    }
    if (result?.ok !== true || result?.approval_required !== true) continue;
    const id = Number(result.approval_id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const name = toolCalls[index]?.function?.name;
    let summary = "一项操作";
    let args = {};
    try {
      const raw = toolCalls[index]?.function?.arguments;
      args = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
    } catch {
      args = {};
    }
    if (name === "task_create" && typeof args.title === "string" && args.title.trim()) {
      summary = "创建任务「" + args.title.trim().slice(0, 120) + "」";
    } else if (name === "task_update_status") {
      summary = "更新任务 #" + String(args.task_id || "未知");
    }
    confirmations.push({ id, summary });
  }
  if (!confirmations.length) return null;
  return confirmations.map(item =>
    "已提交审批 #" + item.id + "：" + item.summary + "。\n操作尚未执行。\n批准并执行：/approve " +
    item.id + "\n拒绝：/reject " + item.id
  ).join("\n\n");
}
