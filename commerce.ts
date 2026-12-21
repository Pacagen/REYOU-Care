import { readFileSync } from "node:fs";
import { z } from "zod";
const id = z.string().regex(/^[1-9]\d*$/);
const match = z.object({ contact: id, order: id, seal: id.optional() });
export async function commerce(display: number, contact: number) {
  const e = process.env;
  if (!e.MATCH_FILE) return [];
  const row = JSON.parse(readFileSync(e.MATCH_FILE, "utf8"))[String(display)];
  if (!row) return [];
  const link = match.parse(row);
  if (
    link.contact !== String(contact) ||
    !e.SHOPIFY_TOKEN ||
    !e.SHOPIFY_DOMAIN ||
    !/^[-a-z0-9]+\.myshopify\.com$/.test(e.SHOPIFY_DOMAIN)
  )
    throw Error();
  const gid = "gid://shopify/Order/" + link.order;
  const r = await fetch(
    "https://" + e.SHOPIFY_DOMAIN + "/admin/api/2026-10/graphql.json",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": e.SHOPIFY_TOKEN,
      },
      body: JSON.stringify({
        query:
          "query($id: ID!) { order(id:$id) { id cancelledAt displayFinancialStatus displayFulfillmentStatus } }",
        variables: { id: gid },
      }),
    },
  );
  if (!r.ok) throw Error();
  const v = (await r.json()) as any;
  const o = v.data?.order;
  if (v.errors || o?.id !== gid) throw Error();
  const facts: string[] = [];
  for (const key of [
    "cancelledAt",
    "displayFinancialStatus",
    "displayFulfillmentStatus",
  ]) {
    if (o[key])
      facts.push(
        "Shopify " + link.order + " " + key + " " + z.string().parse(o[key]),
      );
  }
  if (link.seal && e.SEAL_TOKEN) {
    const s = await fetch(
      "https://app.sealsubscriptions.com/shopify/merchant/api/subscription?id=" +
        link.seal,
      {
        headers: { "X-Seal-Token": e.SEAL_TOKEN },
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      },
    );
    if (!s.ok) throw Error();
    const data = (await s.json()) as any;
    if (
      data.success !== true ||
      String(data.payload.id) !== link.seal ||
      String(data.payload.order_id) !== link.order
    )
      throw Error();
    facts.push(
      "Seal " +
        link.seal +
        " " +
        z
          .enum(["ACTIVE", "PAUSED", "CANCELLED", "EXPIRED"])
          .parse(data.payload.status),
    );
  }
  return facts;
}
