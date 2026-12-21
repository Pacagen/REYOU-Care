const el = (id) => document.getElementById(id);
let selected;
async function call(path, body) {
  const r = await fetch("/queue" + path, {
    headers: { Authorization: "Bearer " + el("key").value },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok)
    throw Error(
      "Access denied or conversation changed. Reload the queue and check Commslayer.",
    );
  return r.json();
}
function action(fn) {
  return async () => {
    el("status").textContent = "";
    try {
      await fn();
    } catch (e) {
      el("status").textContent = e.message;
      el("detail").hidden = true;
    }
  };
}
function button(group, text, fn) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = action(fn);
  el(group).append(b);
}
async function refresh() {
  el("detail").hidden = true;
  el("jobs").replaceChildren();
  const jobs = await call("");
  el("status").textContent = jobs.length + " awaiting review";
  for (const j of jobs)
    button("jobs", "C-" + j.cid + " · " + j.intent, async () => {
      const { proposed_reply, ...notes } = await call("/" + j.mid);
      selected = j.mid;
      el("heading").textContent = "C-" + j.cid;
      el("reply").value = proposed_reply;
      el("notes").textContent = JSON.stringify(notes, null, 2);
      el("detail").hidden = false;
    });
}
el("refresh").onclick = action(refresh);
for (const outcome of ["reviewed", "revised", "escalated", "discarded"])
  button("actions", outcome, async () => {
    await call("/" + selected, {
      outcome,
      revision: outcome === "revised" ? el("reply").value : null,
    });
    await refresh();
  });
