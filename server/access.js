// Student access codes for the Bar10 Coach API.
//
// Codes live in a Supabase table (see supabase/lsat_coach_codes.sql). The coach
// reads it with the service role key, so the table needs no public policies.
// Turning a code off in Supabase takes effect within CACHE_MS on every running
// copy of the coach, with no restart.
//
// If Supabase isn't configured, the comma-separated BAR10_ACCESS_TOKENS list is
// used instead, as before.
import { randomInt } from "node:crypto";

const CACHE_MS = 60_000;
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

export function generateCode(prefix = "bar10") {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${s}`;
}

// Minimal Supabase REST client: only what the coach needs.
export function supabaseStore({ url, serviceKey, fetchImpl = fetch, table = "lsat_coach_codes" }) {
  const base = `${url.replace(/\/$/, "")}/rest/v1/${table}`;
  // New-style keys (sb_secret_...) are not JWTs: Supabase wants them in the
  // apikey header only. Legacy service_role JWTs also go in Authorization.
  const headers = { apikey: serviceKey, "content-type": "application/json" };
  if (!serviceKey.startsWith("sb_")) headers.authorization = `Bearer ${serviceKey}`;

  return {
    async isActive(code) {
      const q = `${base}?select=active&code=eq.${encodeURIComponent(code)}&limit=1`;
      const r = await fetchImpl(q, { headers });
      if (!r.ok) throw new Error(`Supabase read failed (${r.status})`);
      const rows = await r.json();
      return rows.length > 0 && rows[0].active === true;
    },
    // Insert a code. If a row already exists for this Stripe checkout, return it
    // instead, so a retried webhook never issues a second code.
    async issue({ email, source, stripeSessionId }) {
      if (stripeSessionId) {
        const q = `${base}?select=code,email,emailed_at&stripe_session_id=eq.${encodeURIComponent(stripeSessionId)}&limit=1`;
        const r = await fetchImpl(q, { headers });
        if (!r.ok) throw new Error(`Supabase read failed (${r.status})`);
        const rows = await r.json();
        if (rows.length) return { ...rows[0], existing: true };
      }
      const row = { code: generateCode(), email, source, stripe_session_id: stripeSessionId || null };
      const r = await fetchImpl(base, { method: "POST", headers: { ...headers, prefer: "return=representation" }, body: JSON.stringify(row) });
      if (!r.ok) throw new Error(`Supabase insert failed (${r.status})`);
      const [saved] = await r.json();
      return { ...saved, existing: false };
    },
    async markEmailed(code) {
      const q = `${base}?code=eq.${encodeURIComponent(code)}`;
      const r = await fetchImpl(q, { method: "PATCH", headers, body: JSON.stringify({ emailed_at: new Date().toISOString() }) });
      if (!r.ok) throw new Error(`Supabase update failed (${r.status})`);
    },
  };
}

// Answers "may this code use the coach?" with a short per-instance cache.
export function accessChecker({ store, tokens = [], now = () => Date.now(), cacheMs = CACHE_MS }) {
  const fixed = new Set(tokens.filter(Boolean));
  const cache = new Map(); // code -> { ok, at }

  return async function isAllowed(code) {
    if (!code) return false;
    if (!store) return fixed.has(code);
    const hit = cache.get(code);
    if (hit && now() - hit.at < cacheMs) return hit.ok;
    let ok;
    try {
      ok = await store.isActive(code);
    } catch (e) {
      console.error("[bar10] access check failed:", e.message);
      // Fail closed, but keep a recent yes so a Supabase blip doesn't cut off a student mid-question.
      if (hit?.ok && now() - hit.at < 10 * cacheMs) return true;
      throw Object.assign(new Error("The coach can't check access codes right now. Practice mode still works."), { status: 503 });
    }
    cache.set(code, { ok, at: now() });
    return ok;
  };
}
