# AI Chief Worker — deployment scaffold

This is the first runtime scaffold for the owner-only Telegram AI Chief.

## Runtime choice

Cloudflare Workers + D1 is the proposed low-maintenance webhook runtime. Workers Free currently includes up to 100,000 requests/day; D1 Free includes 5 million rows read/day and 100,000 rows written/day. Limits are enforced, so monitor usage. A paid Workers plan starts at $5/month if higher limits or other paid features are needed. Model API usage is separate. See official pricing:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/d1/platform/pricing/

## Required Worker secrets / variables

Secrets (set with Wrangler; never commit them):
- TELEGRAM_BOT_TOKEN
- TELEGRAM_WEBHOOK_SECRET (1–256 chars, random)
- OWNER_TELEGRAM_ID (numeric Telegram user ID)
- AI_API_KEY

Variables:
- AI_MODEL
- AI_API_BASE (optional; defaults to OpenAI-compatible Chat Completions endpoint)

## Setup outline

1. Create a Cloudflare account and a D1 database named `ai-chief-db`.
2. Put the D1 database ID in `wrangler.toml`.
3. Apply `schema.sql` to D1.
4. Set the secrets and variables above.
5. Deploy with Wrangler.
6. Register the HTTPS Worker URL as Telegram webhook using `setWebhook`, including the same `secret_token`.
7. Verify `/health`, then test Telegram /start, /help, /status and ordinary AI conversation.

## Important migration warning

Telegram Bot API cannot use `getUpdates` polling and an outgoing webhook at the same time. The existing PPRGB daily workflow and bootstrap workflow currently call `getUpdates`. Before enabling the webhook, migrate those workflows to use a dedicated stored chat ID (and ensure update polling is removed). Do not enable the webhook until this migration is tested, or daily PPRGB reporting may be interrupted.

## Current implementation boundary

The scaffold supports owner-only private chat, basic commands, model-backed text conversation, short conversation history in D1, webhook secret validation, and update deduplication. It does not yet connect PPRGB, email, calendar, web research, autonomous tools, or approval callbacks. Those are subsequent phases. No external action execution is enabled.
