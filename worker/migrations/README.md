# D1 migrations

Approval storage schema is managed by Wrangler D1 migrations, not by Worker request handling.

## Migration 0001

`0001_create_tool_approvals.sql` adds the approval table and owner/status index. It is additive and does not modify or delete existing task, memory, conversation, or usage data.

## Preview first

From the `worker/` directory:

```sh
npx wrangler d1 migrations list ai-chief-preview-db --remote --config wrangler.preview.toml
npx wrangler d1 migrations apply ai-chief-preview-db --remote --config wrangler.preview.toml
npx wrangler d1 migrations list ai-chief-preview-db --remote --config wrangler.preview.toml
```

Verify the migration is recorded and inspect the resulting table/index before deploying a Worker that uses approval storage.

## Production procedure (manual, separately authorized)

Never run this as part of a Worker deployment workflow. Production requires a separate explicit release approval.

Before applying:
1. Confirm the target is exactly `ai-chief-db` and the configured database ID in `wrangler.toml`.
2. Create and verify a current D1 backup/export using the Cloudflare-supported backup procedure for the account.
3. Review the pending migration list and confirm only the intended migration is pending.
4. Apply explicitly:

```sh
npx wrangler d1 migrations list ai-chief-db --remote --config wrangler.toml
npx wrangler d1 migrations apply ai-chief-db --remote --config wrangler.toml
npx wrangler d1 migrations list ai-chief-db --remote --config wrangler.toml
```

5. Verify `tool_approvals` and its index, then run read-only smoke checks before deploying application code.

## Rollback policy

Migrations are forward-only. Migration 0001 is additive; rolling back Worker code does not require dropping the table. Do not delete the table or its data as a rollback. If a future schema correction is needed, add a reviewed compensating migration. Never apply migrations automatically during Worker startup or deployment.
