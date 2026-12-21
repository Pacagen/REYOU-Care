# RE:YOU Care AI v1

Local build and offline dry run complete. No production deployment or real API generation yet. Use TEAM.md to coordinate access.

## Deploy

1. In a private checkout run `npm ci --ignore-scripts`, `npm run check`, `npm test`, then `node evaluate.ts`. The last command needs no secrets. With an approved API project use `node evaluate.ts --model` to compare predicted decisions on the minimized summaries against manual labels. This calls OpenAI and incurs usage. Review the JSON flags as well as intent. Historical replies are withheld from the model.
2. Build with `docker build -t reyou-care .` or run Node with native TypeScript stripping, SQLite and import.meta.main support. Tested locally with Node 25.6. Docker targets current Node 24 LTS, untested locally. Use one process and one replica, with no overlapping rollouts. Mount an encrypted persistent local volume writable by the node user. Route HTTPS through a trusted proxy, preserve raw webhook bytes and headers, rate limit requests, restrict review paths to company staff and disable caching and body logging. Health check GET /health indicates process liveness only.
3. Set environment variables in the host. Start with MODE=dry and KILL_SWITCH=on. Use a separate testing inbox excluded from both native AI assignment and auto-drafts, or schedule a supervised handoff. Confirm exclusion with an admin and test message before setting NATIVE_AI_EXCLUDED=yes and KILL_SWITCH=off. The flag is an operator attestation. This service cannot disable native AI or detect every rule. Never run two draft systems on the same inbox.
4. Configure Commslayer Settings → Webhooks for message_created at the service HTTPS origin plus /webhook. Store its secret directly. Verify signatures and live identifiers with a controlled inbound conversation. A webhook test payload with synthetic IDs can pass transport and fail history lookup. Check that conversation.id resolves as display ID, message IDs match, ai_agent_id is explicitly null, and a missing draft gives 404. Confirm draft read permission with a known draft. Inspect webhook health and redeliver after outages.
5. Inspect `node service.ts list` and `node service.ts show MESSAGE_ID` inside the protected deployment. Run a supervised dry batch. Review each case against the thread, policy and actual records. Check all five dimensions in Evaluation.md. Stop for any unsupported promise, delayed cancellation, missed escalation or duplicate. No automatic promotion.
6. After support sign-off restart with MODE=review, set REVIEW_KEY, and visit /review behind staff access controls. Only new jobs processed in review mode appear. Recheck the ticket, personalize, and handle all actions manually in the original tools. Record reviewed, revised, escalated or discarded. Only revised stores edited text. No send or approval integration. Outcomes indicate reviewer decisions, not verified customer outcomes.
7. For immediate suspension create the file at DB_PATH with .stop appended, or set KILL_SWITCH=on and restart. Pause the webhook for extended downtime to avoid repeated 503s. An API request in flight may finish. Resume after checking backlog and routing. Re-enable native AI only after external intake stops.

## Environment

| Variable | Value |
|---|---|
| OPENAI_API_KEY | Secret project key |
| OPENAI_MODEL | gpt-5-mini by default. Choose a Responses model supporting low reasoning effort and strict structured outputs. |
| COMMS_TOKEN | Secret Integration bearer token with conversations:read, messages:read, drafts:read only |
| WEBHOOK_SECRET | Secret 64-character signing string, unmodified |
| INBOX_ID | Numeric excluded pilot inbox. RE:YOU Support is 22164. Account 7174 is fixed. |
| MODE | dry by default or review |
| KILL_SWITCH / NATIVE_AI_EXCLUDED | Only off and yes respectively allow work |
| REVIEW_KEY | Independent random secret of at least 32 characters for browser access. Generate in the vault. Missing key disables browser review. |
| HOST / PORT | Local 127.0.0.1 and 8080. Container uses 0.0.0.0 and platform PORT. |
| DB_PATH | Local care.sqlite or /data/care.sqlite in Docker |
| MATCH_FILE | Optional protected read-only JSON file keyed by conversation display ID. Each value has contact (Commslayer contact ID), order (Shopify numeric ID) and optional seal (subscription ID, not internal_id). All IDs are digit strings. A trusted operator must verify ownership and relevance. Never populate from customer text. |
| SHOPIFY_DOMAIN / SHOPIFY_TOKEN | Optional shop.myshopify.com hostname and secret Admin read_orders token. Needed for mapped records. |
| SEAL_TOKEN | Optional secret Merchant API credential for mapped subscriptions. Omit if access cannot be appropriately restricted. |

## Architecture and limits

Signed raw body → five-minute replay check → account, inbox and inbound filter → SQLite WAL → single worker → REST history, draft guard and optional commerce reads → OpenAI Responses strict decision → controlled text assembly and JSON → second snapshot → external queue. Rechecks on opening and recording. Never writes to Commslayer. The documented PUT replaces drafts and offers no documented atomic create-if-absent condition. Even a GET just before PUT leaves a race. Use the external queue until the vendor guarantees safe creation.

Delivery and message IDs are unique for 14 days. Worker waits 15 seconds, retries failures six total attempts with exponential delay, then marks failed. Monitor list for failures, skipped, stale and waiting tickets. Handle exceptions in the inbox. Daily ceiling of 50 completed drafts UTC across both modes. Excess waits. The ceiling does not limit classification API calls on unrelated tickets. Volume, cost, response time and quality are unmeasured. Human support must continue to triage all inbound work. A crash may repeat inference before a result commits.

Reads up to 1,000 messages, uses last 20 public non-activity messages, clips text to 2,400 characters each and strips common quotes, URLs, emails and long numbers. Redaction is partial. Names, health details and other sensitive data may remain. No message bodies in application logs. OpenAI store is false, which alone does not guarantee zero retention. Protect the database, backups, staff sessions and API project. SQLite stores ticket identifiers, draft, reason, confidence, model, prompt version, review outcomes and optional minimized revision. Purge after 14 days while running. Shared review key lacks individual attribution. Require company identity controls upstream. No attachment analysis, no automatic commerce matching, no JayGroup integration. Missing or ambiguous state requires staff checks. Commerce reads are internal only. Seal linkage checks original order ID. Renewals without that link need manual review.

## References and version registry

- [Integration OpenAPI 1.0.0](https://app.commslayer.com/api/integration/v1/openapi.yaml), [signed events](https://docs.commslayer.com/articles/1786524751-how-commslayer-webhooks-work), [tokens](https://docs.commslayer.com/articles/1779553424-where-to-find-your-api-key-integration-tokens). Development MCP already connected to RE:YOU via https://app.commslayer.com/api/v1/mcp with account-specific URL ending /a/7174. Never use MCP credentials in production.
- [Responses structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [model](https://developers.openai.com/api/docs/models/gpt-5-mini), [Shopify order](https://shopify.dev/docs/api/admin-graphql/latest/queries/order), [Seal Merchant](https://www.sealsubscriptions.com/articles/merchant-api-documentation).
- care-v1, no-actions-v1 and general-context-v1 derive from Lan’s supplied service brief, December 2026, sections Goal and Style and Retention. General education only, no efficacy promise. No clinical claims approved or enabled. No claim of individual checkout selection or receipt of emails. Record substantiation, approver, exact wording and version before adding product claims. Increment lan-1.0 for changes. Model output controls selection and internal fields. Customer text comes only from policy.ts.
