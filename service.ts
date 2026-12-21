import { commerce } from "./commerce.ts";
import { DatabaseSync } from "node:sqlite";
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { infer, render, version } from "./policy.ts";
const env = process.env;
const dbPath = env.DB_PATH || "care.sqlite";
const mode = env.MODE || "dry";
const enabled = () =>
  env.KILL_SWITCH === "off" &&
  env.NATIVE_AI_EXCLUDED === "yes" &&
  !existsSync(dbPath + ".stop");
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
export function verify(raw: Buffer, t: string, s: string, key: string) {
  if (
    !/^\d{10}$/.test(t) ||
    Math.abs(Date.now() / 1000 - Number(t)) > 300 ||
    !/^sha256=[a-f0-9]{64}$/.test(s)
  )
    return false;
  return timingSafeEqual(
    Buffer.from(s.slice(7), "hex"),
    createHmac("sha256", key)
      .update(t + ".")
      .update(raw)
      .digest(),
  );
}
export function database(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS jobs(mid INTEGER PRIMARY KEY,delivery TEXT UNIQUE,cid INTEGER,inbox INTEGER,state TEXT DEFAULT 'waiting',tries INTEGER DEFAULT 0,due INTEGER DEFAULT 0,created INTEGER DEFAULT(unixepoch()),finished INTEGER,model TEXT,prompt TEXT,result TEXT,stamp TEXT);
 CREATE TABLE IF NOT EXISTS audit(mid INTEGER,at INTEGER DEFAULT(unixepoch()),outcome TEXT,revision TEXT);`);
  return db;
}
type DB = ReturnType<typeof database>;
export function intake(db: DB, e: any, inbox: number) {
  if (
    e.event !== "message_created" ||
    e.private !== false ||
    e.message_type !== "incoming" ||
    e.account?.id !== 7174 ||
    e.inbox?.id !== inbox
  )
    return;
  if (
    !positive(e.id) ||
    !positive(e.conversation?.id) ||
    typeof e.delivery_id !== "string" ||
    !e.delivery_id
  )
    throw Error();
  db.prepare(
    "INSERT OR IGNORE INTO jobs(mid,delivery,cid,inbox,due) VALUES(?,?,?,?,unixepoch()+15)",
  ).run(e.id, e.delivery_id, e.conversation.id, inbox);
}
type Job = {
  mid: number;
  cid: number;
  inbox: number;
  tries: number;
  stamp?: string;
};
async function get(path: string) {
  const r = await fetch(
    "https://app.commslayer.com/api/integration/v1/conversations/" + path,
    {
      headers: { Authorization: "Bearer " + env.COMMS_TOKEN },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (r.status === 404 && path.endsWith("/draft")) return null;
  if (!r.ok) throw Error();
  return (await r.json()) as any;
}
export const minimize = (s: string) =>
  s
    .split(/\n(?:On .+wrote:|From:|>)/i)[0]
    .replace(/https?:\/\/\S+|\S+@\S+|\+?\d[\d ().-]{6,}\d/g, "[removed]")
    .slice(0, 2400);
export async function snapshot(j: Job, read = get) {
  const c = (await read(j.cid + "?id_type=display_id")).data;
  if (
    c.account_id !== 7174 ||
    c.inbox_id !== j.inbox ||
    c.display_id !== j.cid ||
    !positive(c.id)
  )
    throw Error();
  if (c.status !== "open" || c.ai_agent_id !== null) return null;
  let messages: any[] = [],
    cursor = "";
  for (let n = 0; n < 10; n++) {
    const page = await read(
      c.id +
        "/messages?page[limit]=100" +
        (cursor ? "&page[after]=" + encodeURIComponent(cursor) : ""),
    );
    messages.push(...page.data);
    cursor = page.meta.next_cursor;
    if (!cursor) break;
  }
  if (
    cursor ||
    messages.some(
      (m) =>
        m.conversation_id !== c.id ||
        !positive(m.id) ||
        !Number.isFinite(Date.parse(m.created_at)),
    )
  )
    throw Error();
  const thread = messages
    .filter((m) => m.message_type !== "activity")
    .sort(
      (a, b) =>
        Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id,
    );
  const last = thread.at(-1);
  if (!thread.some((m) => m.id === j.mid)) throw Error();
  if (
    last.id !== j.mid ||
    last.message_type !== "incoming" ||
    last.private !== false ||
    !last.content ||
    last.attachments?.length
  )
    return null;
  if ((await read(c.id + "/draft")) !== null) return null;
  const facts = await commerce(j.cid, c.contact_id);
  const history = JSON.stringify({
    facts,
    subject: minimize(c.subject || ""),
    messages: thread
      .filter((m) => m.private === false)
      .slice(-20)
      .map((m) => [m.message_type, minimize(m.content || "")]),
  });
  return {
    history,
    facts,
    stamp: createHash("sha256")
      .update(JSON.stringify([c.updated_at, history, last.id]))
      .digest("hex"),
  };
}
export async function processJob(
  db: DB,
  j: Job,
  check = snapshot,
  generate = infer,
  active = enabled,
) {
  const finish = (state: string) =>
    db
      .prepare("UPDATE jobs SET state=? WHERE mid=? AND state='waiting'")
      .run(state, j.mid);
  const first = await check(j);
  if (!first) return finish("skipped");
  if (!active()) return;
  const { model, plan } = await generate(first.history);
  const result = render(plan);
  if (!result) return finish("irrelevant");
  result.verified_facts = first.facts;
  if ((await check(j))?.stamp !== first.stamp) return finish("stale");
  if (!active()) return;
  db.prepare(
    "UPDATE jobs SET state=?,result=?,model=?,prompt=?,stamp=?,finished=unixepoch() WHERE mid=? AND state='waiting'",
  ).run(mode, JSON.stringify(result), model, version, first.stamp, j.mid);
}
async function main() {
  process.umask(0o077);
  if (!["dry", "review"].includes(mode)) throw Error("Invalid mode");
  const db = database(dbPath);
  const [cmd, id, outcome] = process.argv.slice(2);
  if (cmd === "list") {
    console.table(
      db
        .prepare(
          "SELECT cid,mid,state,tries,model,json_extract(result,'$.intent') intent FROM jobs ORDER BY created DESC LIMIT 100",
        )
        .all(),
    );
    return;
  }
  if (cmd === "show" || cmd === "record") {
    const j = db
      .prepare("SELECT * FROM jobs WHERE mid=? AND state IN ('dry','review')")
      .get(Number(id)) as any;
    if (!j || !enabled() || j.inbox !== Number(env.INBOX_ID))
      throw Error("Unavailable");
    if ((await snapshot(j))?.stamp !== j.stamp) {
      db.prepare("UPDATE jobs SET state='stale' WHERE mid=?").run(j.mid);
      throw Error("Stale");
    }
    if (cmd === "show") {
      console.log(JSON.stringify(JSON.parse(j.result), null, 2));
      return;
    }
    if (!["discarded", "reviewed", "revised", "escalated"].includes(outcome))
      throw Error("Invalid outcome");
    const revision =
      outcome === "revised"
        ? minimize(await new Response(process.stdin as any).text())
        : null;
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO audit(mid,outcome,revision) VALUES(?,?,?)").run(
      j.mid,
      outcome,
      revision,
    );
    db.prepare("UPDATE jobs SET state=? WHERE mid=?").run(outcome, j.mid);
    db.exec("COMMIT");
    return;
  }
  if (cmd) throw Error("Unknown command");
  if (
    !/^[a-fA-F0-9]{64}$/.test(env.WEBHOOK_SECRET || "") ||
    !env.COMMS_TOKEN ||
    !env.OPENAI_API_KEY ||
    !positive(Number(env.INBOX_ID))
  )
    throw Error("Missing environment");
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      db.exec(
        "DELETE FROM audit WHERE mid IN (SELECT mid FROM jobs WHERE created<unixepoch()-1209600); DELETE FROM jobs WHERE created<unixepoch()-1209600",
      );
      if (!enabled()) return;
      const j = db
        .prepare(
          "SELECT * FROM jobs WHERE state='waiting' AND due<=unixepoch() AND inbox=? AND (SELECT count(*) FROM jobs WHERE finished>=unixepoch('now','start of day'))<50 ORDER BY created,mid LIMIT 1",
        )
        .get(Number(env.INBOX_ID)) as Job | undefined;
      if (j)
        try {
          await processJob(db, j);
        } catch {
          db.prepare(
            "UPDATE jobs SET tries=tries+1,due=unixepoch()+?,state=CASE WHEN tries>=5 THEN 'failed' ELSE 'waiting' END WHERE mid=?",
          ).run(30 * 2 ** j.tries, j.mid);
        }
    } finally {
      busy = false;
    }
  }, 3000);
  createServer(async (req, res) => {
    const end = (n: number) => {
      res.writeHead(n);
      res.end();
    };
    if (req.url === "/health") return end(200);
    if (env.REVIEW_KEY && env.REVIEW_KEY.length >= 32 && mode === "review") {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      );
      if (
        req.method === "GET" &&
        ["/review", "/review.js"].includes(req.url || "")
      ) {
        const js = req.url === "/review.js";
        res.setHeader(
          "Content-Type",
          js ? "text/javascript" : "text/html; charset=utf-8",
        );
        return res.end(readFileSync(js ? "review.js" : "review.html"));
      }
      if (req.url?.startsWith("/queue")) {
        const auth = Buffer.from(req.headers.authorization || "");
        const expected = Buffer.from("Bearer " + env.REVIEW_KEY);
        if (
          !enabled() ||
          auth.length !== expected.length ||
          !timingSafeEqual(auth, expected)
        )
          return end(403);
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/queue" && req.method === "GET")
          return res.end(
            JSON.stringify(
              db
                .prepare(
                  "SELECT mid,cid,json_extract(result,'$.intent') intent FROM jobs WHERE state='review' AND inbox=? ORDER BY created",
                )
                .all(Number(env.INBOX_ID)),
            ),
          );
        try {
          if (!/^\/queue\/\d+$/.test(req.url)) return end(404);
          const mid = Number(req.url.slice(7));
          const row = () =>
            db
              .prepare(
                "SELECT * FROM jobs WHERE mid=? AND inbox=? AND state='review'",
              )
              .get(mid, Number(env.INBOX_ID)) as any;
          const j = row();
          if (!j) return end(409);
          let outcome = "",
            revision = null;
          if (req.method === "POST") {
            let body = "";
            req.setEncoding("utf8");
            for await (const part of req) {
              body += part;
              if (body.length > 10000) return end(413);
            }
            const data = JSON.parse(body);
            outcome = data.outcome;
            if (
              !["reviewed", "revised", "escalated", "discarded"].includes(
                outcome,
              )
            )
              return end(400);
            if (outcome === "revised") revision = minimize(data.revision);
          } else if (req.method !== "GET") return end(405);
          if ((await snapshot(j))?.stamp !== j.stamp) {
            db.prepare(
              "UPDATE jobs SET state='stale' WHERE mid=? AND state='review'",
            ).run(mid);
            return end(409);
          }
          if (!enabled() || !row()) return end(409);
          if (!outcome) return res.end(j.result);
          db.exec("BEGIN IMMEDIATE");
          try {
            db.prepare(
              "INSERT INTO audit(mid,outcome,revision) VALUES(?,?,?)",
            ).run(mid, outcome, revision);
            db.prepare("UPDATE jobs SET state=? WHERE mid=?").run(outcome, mid);
            db.exec("COMMIT");
          } catch {
            db.exec("ROLLBACK");
            throw Error();
          }
          return res.end("{}");
        } catch {
          return end(503);
        }
      }
    }
    if (req.method !== "POST" || req.url !== "/webhook") return end(404);
    if (!enabled()) return end(503);
    try {
      let size = 0;
      const parts: Buffer[] = [];
      for await (const b of req) {
        if ((size += b.length) > 1048576) return end(413);
        parts.push(b);
      }
      const raw = Buffer.concat(parts);
      if (
        !verify(
          raw,
          String(req.headers["x-commslayer-timestamp"]),
          String(req.headers["x-commslayer-signature"]),
          env.WEBHOOK_SECRET!,
        )
      )
        return end(401);
      intake(db, JSON.parse(raw.toString()), Number(env.INBOX_ID));
      end(204);
    } catch {
      end(503);
    }
  }).listen(Number(env.PORT || 8080), env.HOST || "127.0.0.1");
}
if (import.meta.main)
  main().catch(() => {
    console.error(
      "Care unavailable. Check configuration, database and ticket freshness.",
    );
    process.exitCode = 1;
  });
