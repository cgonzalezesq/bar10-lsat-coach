// Bar10 Coach API. Holds the Claude API key and the Bar10 prompts so neither
// ever ships inside the browser extension.
//
// Env:
//   ANTHROPIC_API_KEY    Claude API key (required for real coaching)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  where student access codes live (see access.js)
//   BAR10_ACCESS_TOKENS  comma-separated access codes, used only when Supabase isn't set
//   STRIPE_SECRET_KEY, STRIPE_COACH_PAYMENT_LINKS, RESEND_API_KEY, CODE_EMAIL_FROM  (see issue.js)
//   PORT                 default 8787
//   RATE_LIMIT_PER_HOUR  per access code, default 60
import http from "node:http";
import { pathToFileURL } from "node:url";
import { accessChecker, supabaseStore } from "./access.js";
import { handleStripeEvent, issueOptionsFromEnv } from "./issue.js";
import { verdictFor, MODEL, HINT_SYSTEM, GRADE_SYSTEM, HINT_SCHEMA, GRADE_SCHEMA, questionBlock, workBlock } from "./prompts.js";

const MAX_BODY = 64 * 1024;

export function buildHintRequest({ question, type, work, hints_so_far = [] }) {
  return {
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: HINT_SCHEMA } },
    system: HINT_SYSTEM,
    messages: [{ role: "user", content: `${questionBlock(question, type)}\n\n${workBlock(work, hints_so_far)}` }],
  };
}

export function buildGradeRequest({ question, type, work, official_answer }) {
  const key = official_answer ? `\n<official_answer>${official_answer}</official_answer>` : "";
  return {
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: GRADE_SCHEMA } },
    system: GRADE_SYSTEM,
    messages: [{ role: "user", content: `${questionBlock(question, type)}${key}\n\n${workBlock(work)}` }],
  };
}

export async function callClaude(client, params) {
  let msg;
  try {
    msg = await client.beta.messages.create(params);
  } catch (e) {
    // Never pass the upstream error (or its status) through to students.
    console.error("[bar10] Claude API error:", e.status || "", e.message);
    throw httpError(e.status === 429 ? 503 : 502, "The coach is unavailable right now. Practice mode still works.");
  }
  if (msg.stop_reason === "refusal") throw httpError(422, "The coach could not work this question. Try rephrasing the paste.");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(502, "The coach returned an unreadable answer. Try again.");
  }
}

export function shapeGrade(raw, work, officialAnswer) {
  const clamp = (n) => Math.max(0, Math.min(25, Math.round(Number(n) || 0)));
  const scores = Object.fromEntries(Object.entries(raw.scores).map(([k, v]) => [k, clamp(v)]));
  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  const key = officialAnswer || (raw.correct_answer === "Unknown" ? null : raw.correct_answer);
  return {
    scores,
    total,
    verdict: verdictFor(total),
    correct: key && work?.pick ? key === work.pick : null,
    correct_answer: key || null,
    dna_tag: raw.dna_tag === "None" ? null : raw.dna_tag,
    feedback: raw.feedback,
    next_question: raw.next_question,
  };
}

function validQuestion(body) {
  const q = body?.question;
  return q && typeof q === "object" && (typeof q.stimulus === "string" || typeof q.stem === "string")
    && typeof body.type === "string" && body.work && typeof body.work === "object";
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function createHandler({ client, tokens = [], ratePerHour = 60, now = () => Date.now(), store = null, issue = {}, fetchImpl = fetch }) {
  const usage = new Map(); // token -> [timestamps]
  const isAllowed = accessChecker({ store, tokens, now });

  async function checkAccess(req) {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!(await isAllowed(token))) throw httpError(401, "That access code isn't active. Check your Bar10 account.");
    const hourAgo = now() - 3_600_000;
    const hits = (usage.get(token) || []).filter((t) => t > hourAgo);
    if (hits.length >= ratePerHour) throw httpError(429, "You've hit this hour's coaching limit. Take a break and come back.");
    hits.push(now());
    usage.set(token, hits);
  }

  async function handle(method, path, headers, body) {
    if (method === "GET" && path === "/health") return { status: 200, json: { ok: true, model: MODEL } };
    if (method !== "POST") return { status: 404, json: { error: "Not found" } };
    if (path === "/v1/stripe-webhook") return handleStripeEvent(body, { store, fetchImpl, ...issue });
    await checkAccess({ headers });
    if (!validQuestion(body)) throw httpError(400, "Send a question, its type and the student's work.");
    if (path === "/v1/hint") {
      const r = await callClaude(client, buildHintRequest(body));
      return { status: 200, json: { hint: String(r.hint || "").trim() } };
    }
    if (path === "/v1/grade") {
      const r = await callClaude(client, buildGradeRequest(body));
      return { status: 200, json: shapeGrade(r, body.work, body.official_answer) };
    }
    return { status: 404, json: { error: "Not found" } };
  }

  // Works with a plain Node request, and with Vercel's, which may already
  // have parsed the body. `route` lets a hosting file name its endpoint.
  return async (req, res, route) => {
    const origin = req.headers.origin || "";
    if (origin.startsWith("chrome-extension://")) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("access-control-allow-headers", "content-type, authorization");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    }
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    try {
      let body = {};
      if (req.method === "GET" || req.method === "HEAD") {
        body = {};
      } else if ("body" in req && req.body !== undefined) {
        body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        if (JSON.stringify(body).length > MAX_BODY) throw httpError(413, "That question is too long.");
      } else {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > MAX_BODY) throw httpError(413, "That question is too long.");
        }
        body = raw ? JSON.parse(raw) : {};
      }
      const path = route || new URL(req.url, "http://x").pathname;
      const out = await handle(req.method, path, req.headers, body);
      res.writeHead(out.status, { "content-type": "application/json" }).end(JSON.stringify(out.json));
    } catch (e) {
      const status = e.status || (e instanceof SyntaxError ? 400 : 500);
      if (status === 500) console.error("[bar10]", e);
      res.writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify({ error: status === 500 ? "Something went wrong on our side." : e.message }));
    }
  };
}

export function createApp(opts) {
  const handler = createHandler(opts);
  return http.createServer((req, res) => handler(req, res));
}

export function optionsFromEnv(env = process.env) {
  const store = env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ? supabaseStore({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY })
    : null;
  return {
    tokens: (env.BAR10_ACCESS_TOKENS || "").split(",").map((s) => s.trim()).filter(Boolean),
    ratePerHour: Number(env.RATE_LIMIT_PER_HOUR || 60),
    store,
    issue: issueOptionsFromEnv(env),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const port = Number(process.env.PORT || 8787);
  const opts = optionsFromEnv();
  if (!process.env.ANTHROPIC_API_KEY) console.warn("[bar10] ANTHROPIC_API_KEY is not set; coaching calls will fail.");
  if (!opts.store && !opts.tokens.length) console.warn("[bar10] No Supabase and no BAR10_ACCESS_TOKENS; every request will be refused.");
  createApp({ client: new Anthropic(), ...opts })
    .listen(port, () => console.log(`[bar10] Coach API on http://localhost:${port}`));
}
