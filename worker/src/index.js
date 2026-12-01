const SYSTEM_PROMPT = `你是用户的私人 AI 总管（AI Chief），使用中文交流，除非用户要求其他语言。
你负责理解任务、研究、规划和汇报。必须区分已核实事实、推断和不确定信息；没有接入的数据不得假装已经检查。
未经用户逐项明确批准，不得执行转账、交易、购买、付费订阅、对外发送邮件/消息、公开发布、不可逆操作或其他重大风险操作。
不要索取或泄露密码、验证码、Bot Token、API Key。遇到能力尚未接入的模块，明确说明尚未接入，并给出下一步。
目前你通过 Telegram 接收用户消息。你可以回答一般问题、分析和规划；不能声称已自动执行外部任务，除非工具实际返回成功。`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function telegram(env, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram API error: ${result.description || response.status}`);
  return result.result;
}

async function sendText(env, chatId, text) {
  const chunks = [];
  for (let i = 0; i < text.length; i += 3900) chunks.push(text.slice(i, i + 3900));
  for (const chunk of chunks) {
    await telegram(env, "sendMessage", { chat_id: chatId, text: chunk, disable_web_page_preview: true });
  }
}

async function remember(env, userId, role, content) {
  await env.DB.prepare(
    "INSERT INTO conversation_messages (telegram_user_id, role, content, created_at) VALUES (?, ?, ?, ?)"
  ).bind(String(userId), role, content.slice(0, 12000), Date.now()).run();
}

async function ensureAssistantTables(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS user_memories (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_user_id TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_user_memories_user ON user_memories(telegram_user_id, id DESC)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS ai_usage_daily (usage_date TEXT NOT NULL, telegram_user_id TEXT NOT NULL, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, estimated_neurons INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (usage_date, telegram_user_id))").run();
}
async function getMemories(env, userId) {
  const r = await env.DB.prepare("SELECT id, content FROM user_memories WHERE telegram_user_id = ? ORDER BY id DESC LIMIT 20").bind(String(userId)).all();
  return (r.results || []).reverse();
}
function beijingDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
async function saveUsage(env, userId, input, output, neurons) {
  const date = beijingDate();
  await env.DB.prepare("INSERT INTO ai_usage_daily (usage_date, telegram_user_id, input_tokens, output_tokens, estimated_neurons, requests) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(usage_date, telegram_user_id) DO UPDATE SET input_tokens=input_tokens+excluded.input_tokens, output_tokens=output_tokens+excluded.output_tokens, estimated_neurons=estimated_neurons+excluded.estimated_neurons, requests=requests+1")
    .bind(date, String(userId), input, output, neurons).run();
  return await env.DB.prepare("SELECT input_tokens, output_tokens, estimated_neurons, requests FROM ai_usage_daily WHERE usage_date = ? AND telegram_user_id = ?").bind(date, String(userId)).first();
}
async function getUsageToday(env, userId) {
  return await env.DB.prepare("SELECT input_tokens, output_tokens, estimated_neurons, requests FROM ai_usage_daily WHERE usage_date = ? AND telegram_user_id = ?").bind(beijingDate(), String(userId)).first()
    || { input_tokens: 0, output_tokens: 0, estimated_neurons: 0, requests: 0 };
}

async function getHistory(env, userId) {
  const result = await env.DB.prepare(
    "SELECT role, content FROM conversation_messages WHERE telegram_user_id = ? ORDER BY id DESC LIMIT 12"
  ).bind(String(userId)).all();
  return (result.results || []).reverse().map((row) => ({ role: row.role, content: row.content }));
}

async function askModel(env, userId, text) {
  if (!env.AI) return { answer: "Cloudflare Workers AI 尚未连接。请检查 Worker 的 AI 绑定；现有 OpenAI 配置已保留，但不会自动调用付费 API。", usageText: "" };
  const history = await getHistory(env, userId);
  const memories = await getMemories(env, userId);
  const memoryText = memories.length ? "\n\n用户长期记忆（用户主动保存）：\n" + memories.map(m => "- " + m.content).join("\n") : "";
  const messages = [{ role: "system", content: SYSTEM_PROMPT + memoryText }, ...history];
  const result = await env.AI.run("@cf/qwen/qwen3.8-27b", { messages, temperature: 0.4, max_tokens: 1200 });
  const raw = result?.response || result?.choices?.[0]?.message?.content;
  if (!raw || typeof raw !== "string") throw new Error("Workers AI returned an empty response");
  const answer = raw.trim();
  const usage = result?.usage || result?.meta?.usage || {};
  const real = Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens);
  const input = real ? usage.prompt_tokens : Math.ceil(messages.reduce((n, m) => n + String(m.content || "").length, 0) / 4);
  const output = real ? usage.completion_tokens : Math.ceil(answer.length / 4);
  const neurons = Math.ceil(input * 40909 / 1000000 + output * 290909 / 1000000);
  const total = await saveUsage(env, userId, input, output, neurons);
  const usageText = "\n\n📊 贾维斯本次用量\n" +
    (real ? "Token 数：模型返回的用量数据" : "Token 数：按文本长度估算，非模型实测") + "\n" +
    "输入：" + input + "｜输出：" + output + "\n本次估算消耗：" + neurons + " Neurons\n" +
    "今日累计估算：" + total.estimated_neurons + " Neurons\n免费额度参考：10,000 Neurons/天\n" +
    "贾维斯估算剩余：" + Math.max(0, 10000 - total.estimated_neurons) + " Neurons\n" +
    "说明：仅统计贾维斯；不是 Cloudflare 账户实时余额。";
  return { answer, usageText };
}
async function handleMessage(env, message) {
  const chatId = message.chat?.id;
  const userId = message.from?.id;
  const text = message.text?.trim();
  if (!chatId || !userId || !text) return;
  if (message.chat?.type !== "private") return;
  if (String(userId) !== String(env.OWNER_TELEGRAM_ID)) return;

  if (text.startsWith("/start")) {
    await sendText(env, chatId, "你好，我是 AI 总管。当前正在建设中。\n\n你可以直接用中文给我任务。输入 /help 查看指令，输入 /status 查看接入状态。");
    return;
  }
  if (text.startsWith("/help")) {
    await sendText(env, chatId, "AI 总管指令：\n/today 今日简报\n/status 系统状态\n/market 投资监控（接入中）\n/money 盈利项目（接入中）\n/research 研究任务\n/tasks 任务列表（接入中）\n/remember 内容：保存长期记忆\n/memories：查看长期记忆\n/forget 关键词：删除匹配记忆\n/usage：查看今日用量\n\n普通中文消息可直接对话。涉及资金、付费或对外操作必须逐项审批。");
    return;
  }
  if (text.startsWith("/remember ")) {
    const content = text.slice(10).trim();
    if (!content) { await sendText(env, chatId, "请在 /remember 后面写下要保存的内容。"); return; }
    await env.DB.prepare("INSERT INTO user_memories (telegram_user_id, content, created_at) VALUES (?, ?, ?)").bind(String(userId), content.slice(0, 2000), Date.now()).run();
    await sendText(env, chatId, "已保存这条长期记忆。用 /memories 查看，或 /forget 关键词 删除。"); return;
  }
  if (text === "/memories") {
    const memories = await getMemories(env, userId);
    await sendText(env, chatId, memories.length ? "你的长期记忆：\n" + memories.map((m,i) => (i+1)+". "+m.content).join("\n") : "目前还没有长期记忆。发送 /remember 内容 来保存。"); return;
  }
  if (text.startsWith("/forget ")) {
    const keyword = text.slice(8).trim();
    if (!keyword) { await sendText(env, chatId, "请在 /forget 后面填写关键词。"); return; }
    const r = await env.DB.prepare("DELETE FROM user_memories WHERE telegram_user_id = ? AND instr(content, ?) > 0").bind(String(userId), keyword).run();
    await sendText(env, chatId, "已删除匹配记忆 " + (r.meta?.changes || 0) + " 条。"); return;
  }
  if (text === "/usage") {
    const u = await getUsageToday(env, userId);
    await sendText(env, chatId, "📊 今日贾维斯用量（北京时间）\n请求次数："+u.requests+"\n输入 Token："+u.input_tokens+"\n输出 Token："+u.output_tokens+"\n累计估算："+u.estimated_neurons+" Neurons\n免费额度参考：10,000 Neurons/天\n贾维斯估算剩余："+Math.max(0,10000-u.estimated_neurons)+" Neurons\n注意：不是 Cloudflare 账户实时余额。"); return;
  }
  if (text.startsWith("/status")) {
    await sendText(env, chatId, "Telegram 接收服务：在线\nAI 模型： " + (env.AI ? "Cloudflare Workers AI 已连接（Qwen 3.8 27B）" : "待配置") + "\nOpenAI 备用配置：已保留，不会自动调用付费 API\nPPRGB / 商业 / 邮件日历工具：尚未接入到 AI 总管。");
    return;
  }
  if (/^\/(today|market|money|research|tasks)(\s|$)/.test(text)) {
    await sendText(env, chatId, "已收到你的请求。这个专业模块目前尚未接入，暂时不会伪称已完成监控或执行。下一阶段会逐项接入并提供可核验的结果。");
    return;
  }

  await remember(env, userId, "user", text);
  const result = await askModel(env, userId, text);
  await remember(env, userId, "assistant", result.answer);
  await sendText(env, chatId, result.answer + result.usageText);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "ai-chief", timestamp: new Date().toISOString() });
    }
    if (request.method !== "POST" || url.pathname !== "/telegram/webhook") {
      return new Response("Not found", { status: 404 });
    }
    if (!env.TELEGRAM_WEBHOOK_SECRET ||
        request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }
    let update;
    try {
      update = await request.json();
    } catch {
      return json({ ok: false, error: "invalid_json" }, 400);
    }
    const incomingMessage = update.message;
    if (!incomingMessage ||
        incomingMessage.chat?.type !== "private" ||
        String(incomingMessage.from?.id) !== String(env.OWNER_TELEGRAM_ID)) {
      return json({ ok: true, ignored: true });
    }
    if (update.update_id !== undefined) {
      const inserted = await env.DB.prepare(
        "INSERT OR IGNORE INTO processed_updates (update_id, created_at) VALUES (?, ?)"
      ).bind(update.update_id, Date.now()).run();
      if (inserted.meta?.changes === 0) return json({ ok: true, duplicate: true });
    }
    try {
      await ensureAssistantTables(env);
      await handleMessage(env, incomingMessage);
      return json({ ok: true });
    } catch (error) {
      console.error("AI Chief update failed:", error?.message || "unknown");
      try {
        const chatId = update.message?.chat?.id;
        if (chatId && String(update.message?.from?.id) === String(env.OWNER_TELEGRAM_ID)) {
          await sendText(env, chatId, "刚才处理消息时遇到故障，任务没有确认完成。请稍后重试；故障已记录。");
        }
      } catch {}
      return json({ ok: true, handled_with_error: true });
    }
  },
};
