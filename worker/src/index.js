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

async function getHistory(env, userId) {
  const result = await env.DB.prepare(
    "SELECT role, content FROM conversation_messages WHERE telegram_user_id = ? ORDER BY id DESC LIMIT 12"
  ).bind(String(userId)).all();
  return (result.results || []).reverse().map((row) => ({ role: row.role, content: row.content }));
}

async function askModel(env, userId, text) {
  if (!env.AI_API_KEY || !env.AI_MODEL) {
    return "AI 对话模块的服务端密钥尚未配置。Telegram 消息通道已收到消息，但模型服务还未启用。";
  }
  const history = await getHistory(env, userId);
  const response = await fetch(env.AI_API_BASE || "https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "authorization": `Bearer ${env.AI_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: env.AI_MODEL,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history],
      temperature: 0.4,
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Model API returned HTTP ${response.status}: ${data.error?.message || "unknown error"}`);
  const answer = data.choices?.[0]?.message?.content;
  if (!answer || typeof answer !== "string") throw new Error("Model API returned an empty response");
  return answer.trim();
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
    await sendText(env, chatId, "AI 总管指令：\n/today 今日简报\n/status 系统状态\n/market 投资监控（接入中）\n/money 盈利项目（接入中）\n/research 研究任务\n/tasks 任务列表（接入中）\n\n普通中文消息可直接对话。涉及资金、付费或对外操作必须逐项审批。");
    return;
  }
  if (text.startsWith("/status")) {
    await sendText(env, chatId, "Telegram 接收服务：在线\nAI 模型： " + (env.AI_API_KEY && env.AI_MODEL ? "已配置" : "待配置") + "\nPPRGB / 商业 / 邮件日历工具：尚未接入到 AI 总管。");
    return;
  }
  if (/^\/(today|market|money|research|tasks)(\s|$)/.test(text)) {
    await sendText(env, chatId, "已收到你的请求。这个专业模块目前尚未接入，暂时不会伪称已完成监控或执行。下一阶段会逐项接入并提供可核验的结果。");
    return;
  }

  await remember(env, userId, "user", text);
  const answer = await askModel(env, userId, text);
  await remember(env, userId, "assistant", answer);
  await sendText(env, chatId, answer);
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
