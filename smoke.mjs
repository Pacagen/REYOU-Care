import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const key = randomBytes(32).toString("hex");
for (const mode of ["dry", "review"]) {
  const p = spawn(process.execPath, ["service.ts"], {
    env: {
      ...process.env,
      DB_PATH: ":memory:",
      KILL_SWITCH: "off",
      NATIVE_AI_EXCLUDED: "yes",
      MODE: mode,
      WEBHOOK_SECRET: key,
      OPENAI_API_KEY: "fixture",
      COMMS_TOKEN: "fixture",
      REVIEW_KEY: key,
      INBOX_ID: "2",
      PORT: "18923",
    },
    stdio: "inherit",
  });
  try {
    await delay(850);
    const url = "http://127.0.0.1:18923";
    const status = async (path, opt) => (await fetch(url + path, opt)).status;
    assert.equal(await status("/health"), 200);
    assert.equal(await status("/review"), mode === "dry" ? 404 : 200);
    assert.equal(await status("/queue"), mode === "dry" ? 404 : 403);
    if (mode === "review")
      assert.equal(
        await status("/queue", { headers: { Authorization: "Bearer " + key } }),
        200,
      );
    const body = JSON.stringify({
      event: "message_created",
      message_type: "outgoing",
    });
    const t = String(Math.floor(Date.now() / 1000));
    assert.equal(await status("/webhook", { method: "POST", body }), 401);
    assert.equal(
      await status("/webhook", {
        method: "POST",
        body,
        headers: {
          "X-Commslayer-Timestamp": t,
          "X-Commslayer-Signature":
            "sha256=" +
            createHmac("sha256", key)
              .update(t + "." + body)
              .digest("hex"),
        },
      }),
      204,
    );
    console.log(mode, "HTTP passed");
  } finally {
    p.kill();
    await delay(100);
  }
}
