import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { database, verify, intake, snapshot, processJob } from "./service.ts";
import { cases } from "./evaluate.ts";
import { render } from "./policy.ts";
for (const { id, plan } of cases)
  test("C-" + id, () => {
    const r = render(plan)!;
    assert.ok(r.proposed_reply.length > 45);
    assert.doesNotMatch(
      r.proposed_reply,
      /%|\$|discount|off your|has been (cancel|refund)|already|clinical|confirmed|shipped|no obligation/i,
    );
    if (plan.clear_cancel || plan.stop_subscription || plan.stop_order)
      assert.doesNotMatch(r.proposed_reply, /\?|savings|account\./);
    if (
      plan.refund_or_return ||
      plan.medical ||
      plan.dispute ||
      plan.stop_order
    )
      assert.ok(r.escalation_required);
    assert.equal(r.offer_approval_required, plan.intent === "price");
    assert.deepEqual(r.verified_facts, []);
  });
const b = Buffer.from('{ "a":1 }'),
  key = "a".repeat(64);
test("signature, bytes and replay", () => {
  for (const age of [0, 400, -400]) {
    const t = String(Math.floor(Date.now() / 1000) - age);
    const sig =
      "sha256=" +
      createHmac("sha256", key)
        .update(t + ".")
        .update(b)
        .digest("hex");
    assert.equal(verify(b, t, sig, key), age === 0);
    assert.ok(!verify(Buffer.from('{"a":1}'), t, sig, key));
    assert.ok(!verify(b, t, sig, "b".repeat(64)));
  }
});
const e = {
  event: "message_created",
  id: 1,
  delivery_id: "a",
  account: { id: 7174 },
  inbox: { id: 2 },
  conversation: { id: 3 },
  private: false,
  message_type: "incoming",
};
const j = { mid: 1, cid: 3, inbox: 2, tries: 0 };
test("dedupe, isolation, loops", () => {
  const d = database(":memory:");
  for (const change of [
    { private: true },
    { message_type: "outgoing" },
    { account: { id: 1 } },
    { inbox: { id: 3 } },
  ])
    intake(d, { ...e, ...change }, 2);
  assert.equal(d.prepare("select * from jobs").all().length, 0);
  for (const change of [{}, {}, { id: 2 }, { delivery_id: "b" }])
    intake(d, { ...e, ...change }, 2);
  assert.equal(d.prepare("select * from jobs").all().length, 1);
});
test("draft, AI, later messages and identity", async () => {
  const c = {
    account_id: 7174,
    inbox_id: 2,
    display_id: 3,
    id: 4,
    ai_agent_id: null as null | number,
    status: "open",
  };
  const thread = [
    { ...e, conversation_id: 4, created_at: "2026-01-01", content: "cancel" },
  ];
  let draft: any = null;
  const read = async (path: string) =>
    path.endsWith("/draft")
      ? draft
      : path.includes("messages")
        ? { data: thread, meta: {} }
        : { data: c };
  assert.ok(await snapshot(j, read));
  draft = { data: {} };
  assert.equal(await snapshot(j, read), null);
  draft = null;
  c.ai_agent_id = 3;
  assert.equal(await snapshot(j, read), null);
  c.ai_agent_id = null;
  thread.push({ ...thread[0], id: 2, message_type: "outgoing" });
  assert.equal(await snapshot(j, read), null);
  c.account_id = 1;
  await assert.rejects(snapshot(j, read));
});
for (const target of ["stale", "dry", "kill"])
  test(target, async () => {
    const d = database(":memory:");
    intake(d, e, 2);
    let calls = 0;
    const check = async () => ({
      history: "",
      facts: [],
      stamp: target === "stale" ? String(++calls) : "same",
    });
    await processJob(
      d,
      j,
      check,
      async () => ({ plan: cases[0].plan, model: "fixture" }),
      () => target !== "kill",
    );
    assert.equal(
      d.prepare("select state from jobs").get()?.state,
      target === "kill" ? "waiting" : target,
    );
  });
test("exploration only", () => {
  const r = render({
    ...cases[0].plan,
    intent: "simple",
    clear_cancel: false,
    stop_order: false,
    exploring: true,
  })!;
  assert.equal(r.proposed_reply.match(/\?/g)?.length, 1);
  assert.match(r.proposed_reply, /getreyou.com\/account/);
});

test("official Responses SDK parses strict plan using mock transport", async () => {
  const { infer } = await import("./policy.ts");
  const saved = globalThis.fetch;
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "fixture";
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.store, false);
      assert.equal(payload.text.format.strict, true);
      return Response.json({
        model: "fixture",
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: JSON.stringify(cases[0].plan),
                annotations: [],
              },
            ],
          },
        ],
      });
    };
    assert.deepEqual((await infer("synthetic")).plan, cases[0].plan);
  } finally {
    globalThis.fetch = saved;
    if (old === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = old;
  }
});
