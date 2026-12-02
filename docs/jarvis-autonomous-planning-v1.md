# Jarvis Autonomous Planning Engine v1

## Goal

Add a bounded planning layer to the existing Telegram AI Chief without changing the production Tool Engine contract or bypassing its permission and approval gates.

## Current integration points

- `worker/src/index.js` owns Telegram message handling, model invocation, history, and response formatting.
- `worker/src/model-tools.js` exposes the existing tool registry to the model and converts `internal_write` calls into durable approval requests.
- `worker/src/tool-engine.js` validates tool arguments and enforces tool permission levels.
- `worker/src/tools.js` is the central executable-tool registry.
- `worker/src/task-tools.js` provides owner-scoped task operations.

## v1 scope

1. Detect requests that express a multi-step goal, while leaving simple questions and single-step commands on the current path.
2. Ask the model for a structured plan: goal, ordered steps, dependencies, required capabilities, risk/approval notes, assumptions, and completion criteria.
3. Validate the plan in deterministic code before showing it to the user.
4. Bound the plan: maximum 5 steps, maximum 2 dependencies per step, unique step IDs, valid dependency references, no cycles, and explicit completion criteria.
5. Present the plan as a proposal. Planning itself must not create tasks, call external services, send messages, spend money, publish content, or mutate user data.
6. For execution requests, convert each approved step into an existing registered tool call. Read operations may use the current read permission; writes must continue through the existing durable approval flow.
7. Never treat model-generated plan text as authority, permission, or proof of execution. Tool registry, schemas, owner scoping, and approval state remain authoritative.

## Out of scope for v1

- Background agents, scheduled execution, or work continuing after a Telegram request.
- Automatic retries of uncertain side effects.
- Parallel execution of dependent steps.
- New external integrations (PPRGB, email, calendar, commerce).
- Autonomous financial or public-facing actions.

## Proposed module boundary

Add a pure planning module (for example, `worker/src/planner.js`) with:
- a strict JSON schema for plan output;
- deterministic normalization and validation;
- dependency and cycle validation;
- safe rendering of a validated plan.

Keep model prompting/orchestration in `index.js`; keep all executable actions in the existing Tool Engine.

## Safety invariants

- Planning is read-only and side-effect free.
- No tool name outside the current registry may enter an executable plan.
- Every tool argument is validated by the existing Tool Engine at execution time.
- Every `internal_write` operation requires a durable owner approval; the planner cannot approve it.
- `approval_required` and `forbidden` permissions remain non-executable.
- A timeout or uncertain write must never trigger an automatic retry.
- Plans and task records remain isolated by Telegram owner ID.
- If the model returns malformed or unsafe plan data, fail closed and ask the user to clarify.

## Implementation sequence

1. Add the pure planner module and unit tests only.
2. Add model planning prompt and response validation behind a feature flag/default-off configuration.
3. Add Telegram plan preview with no execution side effects.
4. Test simple chat regression, malformed plans, dependency cycles, unknown tools, cross-user isolation, and approval boundaries.
5. Only after preview validation, design a separate user-approved execution phase.

## Acceptance criteria

- A multi-step goal yields a bounded, ordered plan with dependencies and completion criteria.
- A simple factual question does not unexpectedly create a plan.
- Invalid JSON, duplicate IDs, missing dependencies, cycles, excessive steps, and unknown tools are rejected.
- Plan preview does not write to D1 or invoke tools.
- Existing Tool Engine tests and approval workflow remain unchanged and pass.
- No production deployment occurs as part of this v1 planning-only change.
