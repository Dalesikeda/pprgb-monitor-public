# AI Chief — Telegram Personal AI Command Center

## Product decision

Build an owner-only, Chinese-first autonomous personal AI assistant for the existing Telegram bot:
- Bot: @MyPersonalAI20261130Bot
- Repository: Dalesikeda/pprgb-monitor-public
- Primary timezone: Asia/Shanghai (China Standard Time, UTC+8)

The bot is the single user interface. Specialist capabilities are modular services behind one orchestrator.

## Operating principles

1. Proactive by default: monitor approved sources, identify meaningful changes, propose next actions, and report outcomes.
2. Approval gates: no transfers, trades, purchases, paid subscriptions, external commitments, public posts, or irreversible actions without explicit per-action approval.
3. Least privilege: allowlist the owner's numeric Telegram user ID; reject all other users. Never expose secrets in messages or logs.
4. Read-only first: integrations begin with read-only access; write permissions are added only when explicitly approved.
5. Verifiable reporting: distinguish source facts, inference, uncertainty, stale data, and failed collection. Include source links and timestamps.
6. Resilient operations: persistent state, deduplication, retries with limits, audit logs, health checks, and failure alerts.
7. Keep the existing PPRGB monitor working. Do not replace its workflow or change its schedule as part of the initial bot upgrade.

## Modules

- Chief Orchestrator: natural-language conversation, task classification, routing, memory retrieval, planning, and concise final responses.
- Investment Intelligence: existing PPRGB/Lnfi monitoring, verified market identity, order book, genuine trades only when verifiable, RGB/PPRGB project news, user-defined alert levels.
- AI Business Operator: opportunity research, market validation, lead research, sample generation, sales drafts, pipeline tracking, and profit/cost reporting. No unsolicited outreach or paid spend.
- Global Intelligence: selected AI, technology, crypto/RGB, and business sources; deduplication and significance scoring.
- Personal Operations: reminders, task lists, email/calendar summaries, and follow-up preparation; sending or modifying external items requires approval.
- Execution Worker: allowlisted low-risk tasks, queued jobs, bounded retries, and progress/result notifications.
- Approval & Safety: one-time action IDs, clear action previews, expiry, audit trail, and explicit approve/reject controls.

## Initial command surface

/start — welcome and main menu
/help — capabilities and safety boundaries
/today — daily briefing
/status — service and task health
/market — PPRGB and market summary
/money — AI business pipeline and economics
/research — start a research task
/tasks — pending and recent tasks
/approve <id> — approve a displayed action
/reject <id> — reject a displayed action
/pause and /resume — pause/resume autonomous non-critical work

Natural-language messages remain the primary interface.

## Architecture

Telegram Bot API -> secure webhook receiver -> owner allowlist -> durable update queue -> Chief Orchestrator -> specialist modules/tools -> approval gate when required -> Telegram response.

Proposed first runtime: Cloudflare Workers webhook + D1 storage, to minimize server maintenance. GitHub Actions remains useful for scheduled data collection, existing PPRGB reporting, CI, and bounded batch jobs; it is not the conversational server. The initial scaffold is in `worker/`.

Use a durable database for users, conversation summaries, tasks, approvals, source records, and audit events. Keep credentials in deployment secrets, never in Git.

## Phased delivery

### Phase 0 — Baseline and safety
- Preserve existing Telegram notification and PPRGB workflows.
- Audit existing credentials and current update-delivery mode before enabling webhook or polling.
- Establish owner allowlist and secret-handling rules.
- Verify holdings/cost configuration against the latest user-confirmed values before changing investment reports.

### Phase 1 — Conversational foundation
- Deploy a persistent bot runtime.
- Connect a model API through a server-side secret.
- Implement Chinese natural-language chat, /start, /help, /today, /status, /tasks.
- Add conversation context with bounded retention and owner-only access.
- Add error handling, rate limits, and health checks.

### Phase 2 — Specialist modules
- Connect existing PPRGB monitor outputs as a read-only source.
- Add global intelligence and AI business research workflows.
- Add personal task/reminder and email/calendar read-only summaries where authorized.

### Phase 3 — Autonomous operations
- Durable task queue, schedules, retries, progress updates, and daily briefing.
- Action preview + one-time approval controls.
- Audit trail and pause/resume controls.

### Phase 4 — Reliability and expansion
- Tests, monitoring, backups, cost controls, source quality scoring, and recovery procedures.
- Expand integrations only when they materially improve outcomes and permissions are clear.

## External requirements

The existing Telegram bot token is already stored as a GitHub Actions secret according to project history. Do not request or commit it again. The current PPRGB daily workflow and bootstrap workflow both call `getUpdates`; Telegram does not allow polling and webhook delivery simultaneously. Before enabling the new webhook, migrate those workflows to use a stored chat ID and remove polling from them.

A persistent runtime and a model-provider API credential are required for live AI chat. A ChatGPT subscription is not itself an API credential; API usage and billing are separate. Obtain the provider key through its official console and store it only as a deployment secret.

Before deployment, the owner must provide/confirm the numeric Telegram user ID (not a bot token) for the allowlist and choose/authorize the hosting and model-provider credentials. Never ask the owner to paste a bot token into chat.
