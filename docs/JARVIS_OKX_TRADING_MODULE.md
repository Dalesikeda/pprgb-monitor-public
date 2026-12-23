# Jarvis Trading AI — OKX Module Specification

## Product decision
- Exchange: OKX (欧易).
- Instruments: spot and derivatives (perpetual/futures), subject to account and regional availability.
- User workflow: AI analyzes and drafts; user confirms the exact order; only then may the system submit it.
- Capital plan: small live allocation eventually, with demo-first validation.

## Regional and account eligibility gate
- User reports that the OKX account registration/KYC region and current long-term residence are mainland China.
- User reports that the OKX app displays both Spot and Derivatives entry points. This is a useful UI observation only; it does not establish API access, product eligibility, or permission to place orders.
- Before any live integration, verify the account's actual contracting/service entity, product eligibility, API availability, and applicable regional terms directly in the authenticated OKX account and with OKX official support where needed.
- Never infer eligibility from app navigation visibility, nationality, IP address, or a generic API document. Never advise misrepresenting residence or bypassing geographic restrictions.
- Until eligibility is positively verified, disable live account trading and live order submission. Continue with public market data, offline order previews, mock adapters, and demo-mode tests only where OKX explicitly makes demo access available to this account.
- Do not select an API base domain until the account's service entity and official regional API instructions have been confirmed.

## User journey
1. User asks Jarvis to analyze an instrument.
2. Jarvis fetches current market data and, if locally connected with Read permission, account context.
3. Jarvis presents a timestamped analysis with assumptions and uncertainty.
4. Jarvis prepares an order preview: product, instrument, side, order type, price, size, notional, fees/slippage estimate, margin mode, leverage, reduce-only flag, and risk limits.
5. User confirms that exact preview in Telegram or the local desktop UI.
6. The local agent verifies the approval is fresh, one-use, and still matches the unchanged order payload, then signs and submits to OKX only when the regional/account eligibility gate and all live safety gates have passed.
7. Agent queries order status/fills and reports the exchange order ID, average fill price, fees, and any partial/rejected status.

## Required service boundaries
- Cloud Worker: task routing, user/device authorization, approval state, immutable order-preview hash, expiry and replay protection. Never handles OKX secrets or signs exchange requests.
- Windows agent: local secret storage, API signing, market/account adapter, final pre-trade checks, and exchange execution.
- Model: may propose analysis and an order draft but cannot bypass policy, alter approved payloads, access secrets, or call an unrestricted order endpoint.

## Order approval contract
Approval must include and bind: environment (demo/live), account/sub-account, instrument ID, product type, side, order type, price (if applicable), size, margin mode, leverage (if applicable), reduce-only, attached TP/SL values (if applicable), maximum slippage, maximum notional, and an expiry timestamp.
Any parameter change, quote staleness, instrument change, environment change, or expiry invalidates approval. A new preview and confirmation are required.

## Initial limits (must be configured by user; no silent defaults)
- Maximum order notional.
- Maximum daily realized + unrealized loss threshold and stop behavior.
- Maximum open positions and open orders.
- Allowed spot instruments.
- Allowed derivative instruments and maximum leverage.
- Margin mode policy.
- Maximum quote age and slippage.

Until all required limits are explicitly configured, live trading must be disabled. Never assume a suitable amount or leverage.

## Credential handling
- API keys are created by the user on OKX, not by Jarvis.
- Prefer a dedicated sub-account and separate keys for demo, live read-only, and live trading.
- Store key, secret, and passphrase locally with Windows Credential Manager/DPAPI; never in chat, Telegram, GitHub, Worker environment variables, or model context.
- Use the minimum permissions required. Live trading key: Read + Trade only; Withdraw must remain disabled.
- Use IP allowlisting where practical and keep a documented revocation procedure.

## Test plan
- Unit tests for order normalization, decimal precision, instrument constraints, stale quote detection, risk limits, payload hashing, expiry, and replay rejection.
- Demo integration tests for spot buy/sell and derivatives open/reduce/close paths, with partial fills, rejects, timeouts, duplicate responses, and reconnects.
- Verify every demo request uses the demo environment and cannot route to live.
- Live capability tests must be gated and initially read-only; no real order is part of automated acceptance.

## References
- Official OKX API docs: https://www.okx.com/docs-v5/en/
- Official OKX EEA API docs: https://my.okx.com/docs-v5/en/
- Official OKX API FAQ: https://www.okx.com/help/api-faq
- Official OKX API Agreement (EEA): https://www.okx.com/en-eu/help/okx-api-agreement