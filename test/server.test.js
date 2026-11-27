import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp, buildGradeRequest, buildHintRequest, shapeGrade } from "../server/server.js";

const body = {
  question: { stimulus: "S", stem: "Which one of the following most weakens the argument?", choices: { A: "a", B: "b", C: "c", D: "d", E: "e" } },
  type: "weaken",
  work: { conclusion: "c", prediction: "p", pick: "B", why: "w", eliminations: { A: "x" } },
};

function fakeClient(reply, stop = "end_turn") {
  const calls = [];
  return {
    calls,
    beta: { messages: { create: async (p) => { calls.push(p); return { stop_reason: stop, content: [{ type: "text", text: JSON.stringify(reply) }] }; } } },
  };
}

async function withServer(app, fn) {
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  try { await fn(base); } finally { app.close(); }
}

const post = (base, path, b, token = "good") =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(b) });

test("request shape: model, effort, structured output, refusal fallback, no prefill", () => {
  for (const [req, effort] of [[buildHintRequest(body), "low"], [buildGradeRequest({ ...body, official_answer: "C" }), "medium"]]) {
    assert.equal(req.model, "claude-opus-5-5");
    assert.equal(req.output_config.effort, effort);
    assert.equal(req.output_config.format.type, "json_schema");
    assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
    assert.equal(req.fallbacks, "default");
    assert.equal(req.thinking, undefined);
    assert.equal(req.messages.at(-1).role, "user");
    assert.ok(req.max_tokens <= 16000);
  }
  assert.match(buildGradeRequest({ ...body, official_answer: "C" }).messages[0].content, /<official_answer>C</);
  assert.doesNotMatch(buildHintRequest(body).system, /Logic Games is on/);
});

test("grade shaping clamps scores and sets the verdict", () => {
  const g = shapeGrade({ scores: { logical_accuracy: 30, elimination_reasoning: 20, precision: 20, retrieval_lock_standard: 20 }, correct_answer: "B", dna_tag: null, feedback: "f", next_question: "n" }, body.work);
  assert.equal(g.scores.logical_accuracy, 25);
  assert.equal(g.total, 85);
  assert.equal(g.verdict, "LOCKED");
  assert.equal(g.correct, true);
});

test("API refuses missing access codes and enforces the hourly limit", async () => {
  const app = createApp({ client: fakeClient({ hint: "What is the conclusion?" }), tokens: ["good"], ratePerHour: 2 });
  await withServer(app, async (base) => {
    assert.equal((await post(base, "/v1/hint", body, "bad")).status, 401);
    assert.equal((await post(base, "/v1/hint", body)).status, 200);
    assert.equal((await post(base, "/v1/hint", body)).status, 200);
    assert.equal((await post(base, "/v1/hint", body)).status, 429);
  });
});

test("API returns hints, grades, health, and handles refusals and bad input", async () => {
  const grade = { scores: { logical_accuracy: 5, elimination_reasoning: 10, precision: 10, retrieval_lock_standard: 20 }, correct_answer: "C", dna_tag: "Too Strong", feedback: "f", next_question: "n" };
  await withServer(createApp({ client: fakeClient(grade), tokens: ["good"] }), async (base) => {
    const h = await (await fetch(base + "/health")).json();
    assert.equal(h.ok, true);
    const r = await post(base, "/v1/grade", body);
    const g = await r.json();
    assert.equal(r.status, 200);
    assert.equal(g.verdict, "UNLOCKED");
    assert.equal(g.correct, false);
    assert.equal(g.dna_tag, "Too Strong");
    assert.equal((await post(base, "/v1/grade", { nope: 1 })).status, 400);
    const opt = await fetch(base + "/v1/grade", { method: "OPTIONS", headers: { origin: "chrome-extension://abc" } });
    assert.equal(opt.headers.get("access-control-allow-origin"), "chrome-extension://abc");
  });
  const broken = { beta: { messages: { create: async () => { throw Object.assign(new Error("invalid x-api-key"), { status: 401 }); } } } };
  await withServer(createApp({ client: broken, tokens: ["good"] }), async (base) => {
    const r = await post(base, "/v1/hint", body);
    assert.equal(r.status, 502);
    assert.doesNotMatch((await r.json()).error, /x-api-key/);
  });
  await withServer(createApp({ client: fakeClient({}, "refusal"), tokens: ["good"] }), async (base) => {
    assert.equal((await post(base, "/v1/hint", body)).status, 422);
  });
});

test("Vercel-style call: pre-parsed body and a named route", async () => {
  const { createHandler } = await import("../server/server.js");
  const handler = createHandler({ client: fakeClient({ hint: "Which premise carries the most weight?" }), tokens: ["good"] });
  const out = {};
  const res = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    writeHead(status, h) { out.status = status; return this; },
    end(b) { out.body = b; return this; },
  };
  await handler({ method: "POST", url: "/api/v1/hint", headers: { authorization: "Bearer good" }, body }, res, "/v1/hint");
  assert.equal(out.status, 200);
  assert.match(JSON.parse(out.body).hint, /premise/);
});

test("access codes and limit come from the environment", async () => {
  const { optionsFromEnv } = await import("../server/server.js");
  const o = optionsFromEnv({ BAR10_ACCESS_TOKENS: " a, b ,," });
  assert.deepEqual(o.tokens, ["a", "b"]);
  assert.equal(o.ratePerHour, 60);
  assert.equal(o.store, null);
  assert.equal(optionsFromEnv({ RATE_LIMIT_PER_HOUR: "5" }).ratePerHour, 5);
  assert.ok(optionsFromEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" }).store);
  assert.deepEqual(optionsFromEnv({ STRIPE_COACH_PAYMENT_LINKS: "plink_1, plink_2" }).issue.paymentLinks, ["plink_1", "plink_2"]);
});
