# Jarvis Desktop AI — Architecture and MVP Plan

## Goal

Add a Windows 10 desktop agent to the existing Jarvis AI Chief. The existing Cloudflare Worker remains the Telegram-facing orchestrator and source of truth for user identity, approvals, memory, and task state. A Windows agent runs locally and initiates outbound HTTPS polling; no inbound public port is opened on the user's PC.

## User-selected product requirements
- Operating system: Windows 10.
- Autonomy: most routine operations execute without asking; high-impact actions require explicit approval.
- Control: local desktop execution plus remote task submission and status through the existing Telegram bot.
- Language: Chinese by default.
- Exchange: OKX (欧易); spot and derivatives (perpetual/futures), subject to account and regional eligibility.
- Trading workflow: AI analyzes and prepares an exact order; user reviews and explicitly confirms before any live order is submitted.
- Capital plan: small live allocation eventually, but development starts with read-only data and demo trading.

## Architecture
1. **Telegram / Cloudflare Worker** — accepts authenticated Telegram updates, interprets the user's request, records a desktop task, and exposes authenticated task-claim/result endpoints.
2. **Windows Desktop Agent** — a user-session process that polls the Worker over HTTPS, claims only tasks assigned to the authenticated user/device, and executes an allowlisted action plan.
3. **Perception** — captures the active desktop and uses OCR/accessibility metadata first; image-based interpretation is a fallback. Screen captures are not uploaded unless the task explicitly needs remote vision and the user has enabled it.
4. **Action layer** — controlled mouse/keyboard, browser automation, process launch, and scoped file operations. Start with browser and basic desktop interactions.
5. **Policy gate** — classifies actions by risk. Routine reversible actions can run automatically. Payments, transfers, purchases, external messages/posts, credential entry, security-setting changes, destructive file operations, and privilege elevation require a fresh explicit approval.
6. **Trading service (local-only credentials)** — official OKX API adapter for market data, account read access, demo orders, and only later live spot/derivatives orders. API signing and credentials stay on Windows; the cloud Worker never receives exchange secrets.
7. **Reporting** — sends progress, screenshots only when requested, and final outcomes to the existing Telegram conversation.

## Security requirements
- Never expose a local HTTP control server to the public internet.
- Use outbound HTTPS polling from the PC; authenticate each device with a revocable per-device credential stored using Windows DPAPI / Credential Manager.
- Bind every command to the Telegram user and registered device; reject replayed task IDs and expired commands.
- Do not store Telegram bot tokens, passwords, one-time codes, or API keys in the desktop agent repository. Exchange credentials must remain local and encrypted.
- Do not execute arbitrary shell commands from natural-language text. Use typed, allowlisted actions and parameter validation.
- Require explicit confirmation for destructive, financial, externally visible, credential-related, or privilege-changing actions. Every live trading order requires a fresh confirmation bound to its exact parameters.
- Provide a visible pause/stop control and a kill switch; default to paused after startup until paired.
- Log task ID, action type, timestamps, and outcome; avoid logging secrets or full sensitive screen contents.

## Trading module: OKX

### Supported scope
- Market data: tickers, candles, order books, funding rates, mark/index prices, and instrument specifications where available.
- Portfolio: balances, open orders, positions, margin and P&L, subject to API permissions.
- Spot: prepare limit/market order previews and demo orders; live submission only after one-time user confirmation.
- Derivatives: prepare and demo-test perpetual/futures orders, including direction, contract size, margin mode, leverage, estimated notional, and reduce-only/close parameters. Live orders require a separate confirmation showing all parameters.
- Trade journal: proposed order, user approval, exchange order ID, fills, fees, and outcome; never store secrets.

### Mandatory staged rollout
1. Read-only market data; add account-read access only after local credential storage is ready.
2. Demo trading with a separate OKX demo API key; validate spot and derivatives. Use the required demo header/environment from the relevant regional docs.
3. Live read-only using a dedicated key with Read permission; verify balances, positions, orders, and account mode.
4. Small live trading only after explicit enablement, with a dedicated API key with Read + Trade, no Withdraw permission, preferably on a sub-account. Every order requires fresh confirmation bound to instrument, side, type, size, price, margin mode, leverage, and expiry. Any edit invalidates approval.

### Hard safety controls
- No withdrawals, funding transfers, API-key management, or security-setting changes through Jarvis.
- Never paste API Key, Secret, Passphrase, password, or one-time code into Telegram/ChatGPT. Enter credentials only in a local secure setup flow; store using Windows Credential Manager/DPAPI.
- Never send exchange secrets to the Worker, model provider, logs, screenshots, GitHub, or this repository. Sign requests locally.
- Prefer a dedicated sub-account and minimum permissions. Live key: Read + Trade only; Withdraw disabled. Use IP allowlisting where practical.
- Default to demo. Live mode must be visible, explicit, and revocable.
- Live trading remains disabled until user-configured per-order notional cap, daily loss cap, max open positions/orders, allowed instruments, leverage cap, margin policy, quote age, and slippage limits exist.
- Derivatives default to isolated margin where supported; no automatic leverage increase, cross-margin switch, or margin-mode change.
- Show estimated fees, slippage, notional, margin requirement, and material risks before confirmation. Reject stale quotes and expired previews.
- Approval is one-time, short-lived, and bound to a canonical order payload. Reject edits, replay, duplicates, expiry, or environment mismatch. Verify exchange response and order status after submission.
- A kill switch disables new orders immediately. Position-closing actions also require confirmation unless a narrowly scoped emergency rule is later configured.
- AI analysis is fallible and must not be presented as guaranteed profit or personalized financial advice.

### Regional and account compatibility
- Choose API hostname and product access according to the OKX account's registration region; do not assume the global endpoint applies to an EEA account.
- Verify EEA account eligibility for spot and derivatives before implementation; fail closed if a product or endpoint is unavailable.
- Follow current OKX API terms, authentication, rate limits, and product restrictions.

## MVP milestones
### M0 — Safe local foundation
- Python 3.11+ Windows agent package.
- Tray/status window with Connect, Pause, Stop, and device pairing state.
- Health check and structured local logs.
- No remote execution yet.

### M1 — Local desktop actions
- Screenshot capture on demand.
- OCR/accessibility-based screen inspection.
- Open a URL, focus a window, type ordinary text, click a verified UI target.
- Strict action allowlist and dry-run mode.

### M2 — Telegram task bridge
- Worker task queue and device registration.
- Agent outbound polling, lease/claim, heartbeat, progress, and result reporting.
- User/device authorization and replay protection.

### M3 — Goal-driven workflows
- Browser research and form filling.
- File organization in user-approved folders.
- Multi-step planning with checkpoints, retries, and clear final reports.

### M4 — OKX trading module
- Implement official regional OKX market-data and account-read adapters.
- Build instrument metadata validation and spot/derivatives order previews.
- Add demo-mode spot and derivatives execution and reconciliation.
- Add local encrypted credential storage and risk-limit configuration.
- Implement Telegram order preview and one-time confirmation bound to exact parameters.
- Keep live submission disabled until demo tests pass and the user explicitly enables a dedicated, limited live API key.

### M5 — Preview validation and production rollout
- Test against a dedicated Preview Worker and Preview D1 first.
- Verify authentication, task isolation, pause/stop, approval gates, crash recovery, and Windows 10 compatibility.
- Production integration only after explicit user approval.

## Initial implementation choices
- Python + pywinauto / Windows UI Automation for accessible controls.
- pyautogui only as a constrained fallback for coordinates and keyboard/mouse actions.
- Pillow for screenshots; OCR provider to be selected after measuring local capability and privacy.
- httpx for outbound HTTPS communication.
- pydantic for typed task/action schemas.
- Windows DPAPI-backed credential storage; do not put credentials in config files.

## Non-goals for the first release
- Unrestricted shell or PowerShell execution.
- Silent credential capture or browser-cookie extraction.
- Autonomous live trading without per-order user confirmation; withdrawals or autonomous funding transfers.
- Hidden background control without a visible status indicator.
- Opening inbound remote desktop/control ports.

## Acceptance criteria for the first usable release
- Agent can be installed and started by a non-admin Windows 10 user.
- Pairing is explicit and revocable.
- Telegram task reaches only the paired device for the authenticated user.
- User can pause or stop execution immediately.
- Routine allowlisted actions run without repeated prompts.
- High-risk actions stop and request explicit approval.
- OKX demo spot and derivatives workflows pass test cases before any live-trading capability is enabled.
- Live trading remains disabled unless secrets are locally protected, all risk limits are set, and exact-order confirmation is tested.
- Every task returns a truthful completion/failure report.

## OKX Trading AI — approved scope
- Exchange: OKX (欧易); spot and derivatives/perpetuals, subject to account and regional eligibility.
- Workflow: AI analyzes and prepares a complete order preview; the user confirms the exact order before any live submission.
- Rollout: public market data -> account read-only -> OKX demo spot and derivatives -> live read-only -> small live trading only after explicit enablement and successful demo acceptance.
- API credentials and request signing remain on Windows, protected by Windows Credential Manager/DPAPI. Never send secrets to Telegram, model context, Cloudflare Worker, logs, GitHub, or this repository.
- Live API key: Read + Trade only, never Withdraw; prefer a dedicated sub-account and IP allowlisting where practical.
- Each live order needs fresh, one-use, short-lived confirmation bound to environment, account, instrument, side, type, price, size, margin mode, leverage, reduce-only/TP/SL, slippage, notional, and expiry. Any edit or stale quote invalidates approval.
- Live trading remains disabled until user-configured order notional, daily loss, open position/order, allowed instrument, leverage, margin, quote-age, and slippage limits exist. No silent defaults.
- Derivatives default to isolated margin where supported; no automatic leverage increase or margin-mode change. Withdrawals, funding transfers, and API/security settings are outside Jarvis authority.
- Visible kill switch disables new orders. Verify exchange status/fills and journal order IDs, fills, fees, and outcomes without secrets.
- Resolve API hostname and product access from the OKX account's registration entity; verify EEA eligibility and fail closed if a product is unavailable.

### OKX milestone
Implement regional market/account-read adapters, order previews, demo spot/derivatives execution and reconciliation, local credential storage, risk limits, and Telegram/local exact-order confirmation. Live order submission stays disabled until demo tests pass and the user explicitly enables a dedicated limited-permission key.
