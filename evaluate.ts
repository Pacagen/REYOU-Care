import { readFileSync } from "node:fs";
import { Plan, render, infer } from "./policy.ts";
export const cases = readFileSync("cases.tsv", "utf8")
  .trim()
  .split("\n")
  .map((line) => {
    const [id, intent, flags, summary, comparison] = line.split("\t");
    const flag = (s: string) => flags.includes(s);
    const plan = Plan.parse({
      intent,
      clear_cancel: flag("c"),
      stop_order: flag("o"),
      stop_subscription: flag("s"),
      refund_or_return: flag("f"),
      dispute: flag("r"),
      medical: flag("m"),
      exploring: false,
      confidence: 1,
      cancellation_reason: summary,
      customer_sentiment: "unrated",
    });
    return { id, summary, comparison, plan };
  });
if (import.meta.main) {
  const live = process.argv.includes("--model");
  console.log(
    "# RE:YOU historical replay\n\n" +
      (live
        ? "Model on minimized summaries"
        : "Offline composition using manual labels") +
      " · No customer writes\n",
  );
  for (const { id, summary, comparison, plan } of cases) {
    const guess = live
      ? await infer(JSON.stringify([["incoming", summary]]))
      : { plan, model: "manual" };
    const result = render(guess.plan);
    console.log(
      "## C-" +
        id +
        " · " +
        (result?.intent || "skipped") +
        " · expected " +
        plan.intent +
        "\n\n" +
        summary +
        "\n\n" +
        comparison +
        "\n\n" +
        (result?.proposed_reply || "No draft").replace(/^/gm, "> ") +
        "\n",
    );
    if (live) console.log(JSON.stringify(guess));
  }
}
