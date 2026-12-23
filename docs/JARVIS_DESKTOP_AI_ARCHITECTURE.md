# Jarvis Desktop AI — Architecture and MVP Plan

## Goal

Add a Windows 10 desktop agent to the existing Jarvis AI Chief. The existing Cloudflare Worker remains the Telegram-facing orchestrator and source of truth for user identity, approvals, memory, and task state. A Windows agent runs locally and initiates outbound HTTPS polling; no inbound public port is opened on the user's PC.

## User-selected product requirements
- Operating system: Windows 10.
- Autonomy: most routine operations execute without asking; high-impact actions require explicit approval.
- Control: local desktop execution plus remote task submission and status through the existing Telegram bot.
- Language: Chinese by default.

## Architecture
1. **Telegram / Cloudflare Worker** — accepts authenticated Telegram updates, interprets the user's request, records a desktop task, and exposes authenticated task-claim/result endpoints.
2. **Windows Desktop Agent** — a user-session process that polls the Worker over HTTPS, claims only tasks assigned to the authenticated user/device, and executes an allowlisted action plan.
3. **Perception** — captures the active desktop and uses OCR/accessibility metadata first; image-based interpretation is a fallback. Screen captures are not uploaded unless the task explicitly needs remote vision and the user has enabled it.
4. **Action layer** — controlled mouse/keyboard, browser automation, process launch, and scoped file operations. Start with browser and basic desktop interactions.
5. **Policy gate** — classifies actions by risk. Routine reversible actions can run automatically. Payments, transfers, purchases, external messages/posts, credential entry, security-setting changes, destructive file operations, and privilege elevation require a fresh explicit approval.
6. **Reporting** — sends progress, screenshots only when requested, and final outcomes to the existing Telegram conversation.

## Security requirements
- Never expose a local HTTP control server to the public internet.
- Use outbound HTTPS polling from the PC; authenticate each device with a revocable per-device credential stored using Windows DPAPI / Credential Manager.
- Bind every command to the Telegram user and registered device; reject replayed task IDs and expired commands.
- Do not store Telegram bot tokens, passwords, one-time codes, or API keys in the desktop agent repository.
- Do not execute arbitrary shell commands from natural-language text. Use typed, allowlisted actions and parameter validation.
- Require explicit confirmation for destructive, financial, externally visible, credential-related, or privilege-changing actions.
- Provide a visible pause/stop control and a kill switch; default to paused after startup until paired.
- Log task ID, action type, timestamps, and outcome; avoid logging secrets or full sensitive screen contents.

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

### M4 — Preview validation and production rollout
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
- Autonomous payments, trading, purchases, public posting, or sending messages.
- Hidden background control without a visible status indicator.
- Opening inbound remote desktop/control ports.

## Acceptance criteria for the first usable release
- Agent can be installed and started by a non-admin Windows 10 user.
- Pairing is explicit and revocable.
- Telegram task reaches only the paired device for the authenticated user.
- User can pause or stop execution immediately.
- Routine allowlisted actions run without repeated prompts.
- High-risk actions stop and request explicit approval.
- Every task returns a truthful completion/failure report.