// Issues a student access code when someone pays for the Wrong Answer Journal.
//
// Stripe calls POST /v1/stripe-webhook on "checkout.session.completed". The coach
// doesn't trust the posted body: it takes only the event id and fetches that
// event back from Stripe with Bar10's key, so a forged call can't mint a code.
// It then issues a code for the buyer's email, once per checkout, and emails it.
//
// Env:
//   STRIPE_SECRET_KEY            restricted key that can read Events (required)
//   STRIPE_COACH_PAYMENT_LINKS   comma-separated Payment Link ids (plink_...) that sell the coach
//   RESEND_API_KEY, CODE_EMAIL_FROM   to email the code; without them the code is saved, not sent

const STRIPE_API = "https://api.stripe.com/v1";

export function issueOptionsFromEnv(env = process.env) {
  return {
    stripeKey: env.STRIPE_SECRET_KEY || "",
    paymentLinks: (env.STRIPE_COACH_PAYMENT_LINKS || "").split(",").map((s) => s.trim()).filter(Boolean),
    resendKey: env.RESEND_API_KEY || "",
    emailFrom: env.CODE_EMAIL_FROM || "",
  };
}

// Is this checkout a purchase of the coach? Only Payment Links listed in
// STRIPE_COACH_PAYMENT_LINKS count, or a checkout tagged bar10_product=lsat-coach,
// so tutoring and other Bar10 sales never issue codes.
export function isCoachPurchase(session, paymentLinks) {
  if (!session || !["paid", "no_payment_required"].includes(session.payment_status)) return false;
  if (session.metadata?.bar10_product === "lsat-coach") return true;
  return Boolean(session.payment_link) && paymentLinks.includes(session.payment_link);
}

export function codeEmail(code) {
  return {
    subject: "Your Bar10 Wrong Answer Journal access code",
    text: `Thanks for joining the Bar10 Wrong Answer Journal.

Your access code: ${code}

To start:
1. Install the Bar10 Wrong Answer Journal extension in Chrome.
2. Open it, go to Settings, and paste your code.
3. Highlight any Logical Reasoning question, right-click, and choose "Add to Wrong Answer Journal".

Keep this code to yourself. It's tied to your account.

Bar10 Prep`,
  };
}

export async function sendCodeEmail({ to, code, resendKey, emailFrom, fetchImpl = fetch }) {
  if (!resendKey || !emailFrom) return false;
  const { subject, text } = codeEmail(code);
  const r = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from: emailFrom, to: [to], subject, text }),
  });
  if (!r.ok) throw new Error(`Email send failed (${r.status})`);
  return true;
}

export async function handleStripeEvent(body, { store, stripeKey, paymentLinks, resendKey, emailFrom, fetchImpl = fetch }) {
  if (!store || !stripeKey) return { status: 503, json: { error: "Code issuing isn't set up." } };
  const id = body?.id;
  if (typeof id !== "string" || !/^evt_[A-Za-z0-9]+$/.test(id)) return { status: 400, json: { error: "Not a Stripe event." } };

  const r = await fetchImpl(`${STRIPE_API}/events/${id}`, { headers: { authorization: `Bearer ${stripeKey}` } });
  if (r.status === 404) return { status: 400, json: { error: "Unknown event." } };
  if (!r.ok) return { status: 502, json: { error: "Couldn't confirm the event with Stripe." } };
  const event = await r.json();

  if (event.type !== "checkout.session.completed") return { status: 200, json: { ignored: event.type } };
  const session = event.data?.object;
  if (!isCoachPurchase(session, paymentLinks)) return { status: 200, json: { ignored: "not a coach purchase" } };
  const email = session.customer_details?.email || session.customer_email;
  if (!email) return { status: 200, json: { ignored: "no email on checkout" } };

  const row = await store.issue({ email, source: "stripe", stripeSessionId: session.id });
  let emailed = Boolean(row.emailed_at);
  if (!emailed) {
    try {
      emailed = await sendCodeEmail({ to: email, code: row.code, resendKey, emailFrom, fetchImpl });
      if (emailed) await store.markEmailed(row.code);
    } catch (e) {
      // The code is saved; Stripe will retry and we'll try the email again.
      console.error("[bar10] code email failed:", e.message);
      return { status: 502, json: { error: "Code saved, email failed." } };
    }
  }
  return { status: 200, json: { issued: !row.existing, emailed } };
}
