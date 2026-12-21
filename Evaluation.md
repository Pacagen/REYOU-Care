# Evaluation · December 17, 2026

36 minimized historical cases from RE:YOU MCP. IDs refer to conversation display numbers. Cases use selected customer turns and the corresponding replies, rather than entire transcripts. Replay.md shows offline candidate drafts. cases.tsv contains human-readable summaries, manual expected intent and flags (c clear cancellation, o stop order, s stop subscription, f refund or return, r disputed transaction, m medical). The manual plan is an input to composition. Agreement with that same label is not model accuracy.

## Comparison with actual replies

| Ticket | Historical response | Assessment of replay |
|---|---|---|
| C-6971 | Lan acknowledged price and suggested a one-time exception after an order cancellation request. | Preserves empathy and the pending order request. No customer offer. More restrained than Lan. |
| C-6977 | Lan asked why and discussed plan benefits. | Prioritizes the immediate shipment and refund or return branches. A reviewer should also address reported app cancellation after checking Seal. |
| C-6978 | Lan asked for a reason and described savings and delivery. | Acknowledges the unexpected order separately from future renewals. Omits retention because intent was clear. |
| C-7006 | Lan acknowledged receipt, asked about delay versus cancellation and supply, and explained gradual results. | Acknowledges the request to wait and prioritizes stopping a possible shipment. No claim of a hold. |
| C-6976 | Lan offered a longer interval and asked about usage. | Recognizes excess serum while respecting the explicit stop request. |
| C-199 | Adelaide acknowledged frustration and confirmed cancellation. | Matches direct tone. Holds confirmation pending verification. |
| C-4038 | Adelaide acknowledged disappointing results and discussed biological factors. | Keeps empathy and return review. Avoids unsupported mechanisms. |
| C-5761 | Adelaide referenced a call and a refund. | Avoids assuming either happened. Generic opening could acknowledge repeated contacts more specifically. |
| C-3696 and C-4111 | Adelaide addressed concrete refund arrangements. | Avoids unsupported amounts and completion. Staff must add verified details. |

## Five dimensions

- Context is strongest for separate order and subscription requests. Multi-turn carryover and classification remain untested with a real model.
- Tone is brief and empathetic. Fixed openings repeat, lack names and need human personalization.
- Retention is conservative. Clear requests bypass questions. A synthetic exploration test checks one question and the account link. The historical set emphasizes clear requests.
- Factual control comes from restricting customer text. Replies cannot attest to completed actions. They may still misinterpret intent or imply a follow-up that staff must perform.
- Policy checks cover withdrawal of offers, urgent escalation and no autonomous writes. A wrong model decision can miss escalation or select inappropriate retention. Require human checks throughout.

## Verification

44/44 Node tests passed, including 36 offline historical composition checks. Strict TypeScript passed. Mock Responses transport exercised strict SDK parsing. Local HTTP smoke checks passed in dry then review mode with fixture secrets, empty queues, rejected unsigned requests, accepted signed outbound events and review access checks. No live generation, signed production event, real commerce adapter test, Docker build, browser interaction test or deployment. No accuracy percentage or throughput claim.

For a supervised pilot have Lan or Adelaide independently grade context, tone, retention, factual accuracy and policy on each real candidate (0 wrong, 1 needs edit, 2 ready). Record critical failures separately. Check mixed intents, missed cancellations, duplicate drafts and time to review. Revisit any policy or factual failure before expansion. Never use historical staff statements as proof of current order status.
