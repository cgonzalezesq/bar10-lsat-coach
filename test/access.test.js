import { test } from "node:test";
import assert from "node:assert/strict";
import { accessChecker, generateCode, supabaseStore } from "../server/access.js";
import { handleStripeEvent, isCoachPurchase, codeEmail } from "../server/issue.js";
import { createApp } from "../server/server.js";

// In-memory stand-in for the Supabase table.
function memoryStore(rows = []) {
  const table = rows.map((r) => ({ active: true, ...r }));
  let reads = 0;
  return {
    table,
    get reads() { return reads; },
    async isActive(code) { reads++; const r = table.find((x) => x.code === code); return Boolean(r?.active); },
    async issue({ email, source, stripeSessionId }) {
      const old = table.find((x) => stripeSessionId && x.stripe_session_id === stripeSessionId);
      if (old) return { ...old, existing: true };
      const row = { code: generateCode(), email, source, stripe_session_id: stripeSessionId, active: true, emailed_at: null };
      table.push(row);
      return { ...row, existing: false };
    },
    async markEmailed(code) { table.find((x) => x.code === code).emailed_at = "now"; },
  };
}

test("codes look like bar10-xxxxxxxx with no look-alike letters", () => {
  const c = generateCode();
  assert.match(c, /^bar10-[a-z2-9]{8}$/);
  assert.doesNotMatch(c.slice(6), /[01oil]/);
  assert.notEqual(generateCode(), generateCode());
});

test("Supabase codes: active works, turned-off code stops after the cache window, no restart", async () => {
  const store = memoryStore([{ code: "bar10-aaaa", email: "s@x.com" }]);
  let t = 0;
  const ok = accessChecker({ store, now: () => t });
  assert.equal(await ok("bar10-aaaa"), true);
  assert.equal(await ok("bar10-nope"), false);
  assert.equal(await ok(""), false);
  store.table[0].active = false;
  assert.equal(await ok("bar10-aaaa"), true, "cached for up to a minute");
  t += 61_000;
  assert.equal(await ok("bar10-aaaa"), false);
});

test("Supabase outage: recent yes survives a blip, unknown code gets a 503", async () => {
  let t = 0, down = false;
  const store = { async isActive() { if (down) throw new Error("down"); return true; } };
  const ok = accessChecker({ store, now: () => t });
  assert.equal(await ok("bar10-a"), true);
  down = true; t += 120_000;
  assert.equal(await ok("bar10-a"), true);
  await assert.rejects(ok("bar10-b"), (e) => e.status === 503);
});

test("without Supabase the env list still works", async () => {
  const ok = accessChecker({ store: null, tokens: ["a"] });
  assert.equal(await ok("a"), true);
  assert.equal(await ok("b"), false);
});

test("Supabase REST client: queries and inserts with the service key", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    if (init.method === "POST") return new Response(JSON.stringify([{ code: JSON.parse(init.body).code, email: "s@x.com", emailed_at: null }]), { status: 201 });
    if (url.includes("stripe_session_id")) return new Response("[]");
    return new Response(JSON.stringify([{ active: true }]));
  };
  const s = supabaseStore({ url: "https://p.supabase.co/", serviceKey: "svc", fetchImpl });
  assert.equal(await s.isActive("bar10-a b"), true);
  assert.equal(calls[0].url, "https://p.supabase.co/rest/v1/lsat_coach_codes?select=active&code=eq.bar10-a%20b&limit=1");
  assert.equal(calls[0].init.headers.authorization, "Bearer svc");
  const row = await s.issue({ email: "s@x.com", source: "stripe", stripeSessionId: "cs_1" });
  assert.match(row.code, /^bar10-/);
  assert.equal(row.existing, false);
  assert.equal(JSON.parse(calls.at(-1).init.body).stripe_session_id, "cs_1");
});

test("Supabase REST client: new-style secret keys go in the apikey header only", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => { calls.push(init); return new Response(JSON.stringify([{ active: false }])); };
  const s = supabaseStore({ url: "https://p.supabase.co", serviceKey: "sb_secret_abc", fetchImpl });
  assert.equal(await s.isActive("bar10-x"), false);
  assert.equal(calls[0].headers.apikey, "sb_secret_abc");
  assert.equal(calls[0].headers.authorization, undefined);
});

// Fake Stripe + email provider.
function fakeNet(event) {
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    if (url.startsWith("https://api.stripe.com/v1/events/")) {
      if (init.headers.authorization !== "Bearer sk_test") return new Response("{}", { status: 401 });
      return url.endsWith(event.id) ? new Response(JSON.stringify(event)) : new Response("{}", { status: 404 });
    }
    if (url === "https://api.resend.com/emails") { sent.push(JSON.parse(init.body)); return new Response("{}"); }
    throw new Error("unexpected " + url);
  };
  return { fetchImpl, sent };
}

const paid = (over = {}) => ({
  id: "evt_1", type: "checkout.session.completed",
  data: { object: { id: "cs_1", payment_status: "paid", payment_link: "plink_coach", customer_details: { email: "maya@x.com" }, ...over } },
});
const opts = { stripeKey: "sk_test", paymentLinks: ["plink_coach"], resendKey: "re_test", emailFrom: "Bar10 <coach@bar10prep.com>" };

test("paying for the coach issues one code and emails it, even if Stripe retries", async () => {
  const store = memoryStore();
  const { fetchImpl, sent } = fakeNet(paid());
  const r1 = await handleStripeEvent({ id: "evt_1" }, { store, fetchImpl, ...opts });
  assert.deepEqual(r1, { status: 200, json: { issued: true, emailed: true } });
  assert.equal(store.table.length, 1);
  assert.equal(store.table[0].email, "maya@x.com");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0], "maya@x.com");
  assert.ok(sent[0].text.includes(store.table[0].code));
  const r2 = await handleStripeEvent({ id: "evt_1" }, { store, fetchImpl, ...opts });
  assert.deepEqual(r2.json, { issued: false, emailed: true });
  assert.equal(store.table.length, 1);
  assert.equal(sent.length, 1, "no second email");
});

test("other purchases, unpaid checkouts and forged events issue nothing", async () => {
  const store = memoryStore();
  for (const ev of [paid({ payment_link: "plink_tutoring" }), paid({ payment_status: "unpaid" }), { ...paid(), type: "invoice.paid" }]) {
    const { fetchImpl } = fakeNet(ev);
    assert.equal((await handleStripeEvent({ id: "evt_1" }, { store, fetchImpl, ...opts })).status, 200);
  }
  const { fetchImpl } = fakeNet(paid());
  assert.equal((await handleStripeEvent({ id: "evt_forged" }, { store, fetchImpl, ...opts })).status, 400);
  assert.equal((await handleStripeEvent({ id: "../x" }, { store, fetchImpl, ...opts })).status, 400);
  assert.equal((await handleStripeEvent({ id: "evt_1" }, { store, fetchImpl, ...opts, stripeKey: "" })).status, 503);
  assert.equal(store.table.length, 0);
});

test("a checkout tagged bar10_product=lsat-coach counts; no email setup still saves the code", async () => {
  assert.equal(isCoachPurchase({ payment_status: "paid", metadata: { bar10_product: "lsat-coach" } }, []), true);
  const store = memoryStore();
  const { fetchImpl, sent } = fakeNet(paid());
  const r = await handleStripeEvent({ id: "evt_1" }, { store, fetchImpl, ...opts, resendKey: "" });
  assert.deepEqual(r.json, { issued: true, emailed: false });
  assert.equal(sent.length, 0);
  assert.equal(store.table.length, 1);
});

test("the email gives the code and the three setup steps", () => {
  const { subject, text } = codeEmail("bar10-abcdefgh");
  assert.match(subject, /access code/);
  assert.match(text, /bar10-abcdefgh/);
  assert.match(text, /Settings/);
  assert.doesNotMatch(text, /Logic Games/);
});

test("the API uses Supabase codes end to end, and the webhook needs no access code", async () => {
  const store = memoryStore([{ code: "bar10-good", email: "s@x.com" }]);
  const client = { beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: '{"hint":"What is the conclusion?"}' }] }) } } };
  const { fetchImpl } = fakeNet(paid());
  const app = createApp({ client, store, issue: opts, fetchImpl });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const body = { question: { stimulus: "S", stem: "Q?" }, type: "weaken", work: { conclusion: "c" } };
  const post = (path, b, token) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(b) });
  try {
    assert.equal((await post("/v1/hint", body, "bar10-good")).status, 200);
    assert.equal((await post("/v1/hint", body, "bar10-bad")).status, 401);
    const w = await post("/v1/stripe-webhook", { id: "evt_1" });
    assert.equal(w.status, 200);
    assert.equal(store.table.length, 2);
    assert.equal((await post("/v1/hint", body, store.table[1].code)).status, 200);
  } finally { app.close(); }
});
