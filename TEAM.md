# RE:YOU Care AI · Engineering handoff

Please confirm the existing company platform, the owner of each item below, and whether processing customer correspondence through the company OpenAI API project is approved. Share names and access paths only. Enter secret values directly in the hosting platform.

| Owner | What we need |
|---|---|
| Infrastructure | One always-on Node container, one replica, HTTPS hostname, encrypted persistent local disk mounted at /data writable by UID 1000, secret manager, outbound HTTPS, access logs without headers or content. Use private staff SSO for /review, /review.js and /queue paths. Only POST /webhook needs public ingress. |
| AI platform | Project API key with Responses access, approved reasoning model, usage alerts and retention review. A ChatGPT login alone cannot run the backend. |
| Commslayer admin | RE:YOU account 7174, Support inbox 22164. Create a separate token with only conversations:read, messages:read and drafts:read. Configure a signed message_created webhook in staging first. No write scopes. Verify the native assistant and AI drafting rules exclude the pilot inbox before live intake. Leave normal coverage running during setup. |
| Commerce team | Optional read-only Shopify Admin order access, shop domain, Seal Merchant token with restricted access if available, trusted ticket-to-contact and order mapping. Supply JayGroup’s official read interface and access process, if available. |
| Support lead | Assign human reviewers for cancellations and urgent escalations. Review the historical replay, approved copy and model pilot. Keep the inbox monitored independently. |

**Decision needed first** — Which existing company host and secret manager should we use, and who can grant deployment access? No new hosting account is necessary if the infrastructure above exists.

The service cannot send, cancel, refund or apply discounts. It holds drafts outside Commslayer because its documented draft writer replaces existing text. Staff manually verify and use replies. See README.md for cutover.
