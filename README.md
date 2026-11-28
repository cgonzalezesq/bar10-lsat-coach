# Bar10 Wrong Answer Journal

A Chrome extension that coaches LSAT Logical Reasoning the Bar10 way, plus the small
Bar10 Coach API that holds the Claude key. Spec: "Bar10 Wrong Answer Journal extension spec" (Claude Doc).

**Flow:** capture a question (paste, or highlight it and right-click **Add to Wrong Answer Journal**) →
the question type is named with its method → **Retrieval Lock**: the student writes the conclusion,
a prediction, a pick, why it works and why each other choice is out → up to 3 **Socratic hints** →
**grade** on the 4 × 25 Retrieval Lock rubric (LOCKED 85+, PARTIAL 60 to 84, UNLOCKED below 60) →
**Mistake DNA** tag → saved to a **review queue** on the 1, 3, 7, 14, 30 day ladder, then monthly.

Logical Reasoning only. Logic Games is no longer on the LSAT and is left out.

## Try the extension

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick the `extension/` folder.
2. Click the Bar10 icon to open the side panel.

With no API set up it runs in **practice mode**: built-in Bar10 question stacks and a checklist
score, clearly labeled as not AI. Review data stays in the browser (`chrome.storage.local`).

## Run the Coach API

```
cd server
npm install
ANTHROPIC_API_KEY=... BAR10_ACCESS_TOKENS=code1,code2 npm start
```

Then in the side panel's **Settings**, enter `http://localhost:8787` and one access code.

| Env var | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key. Lives only on the server, never in the extension. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Where student access codes live (table `lsat_coach_codes`). Mark the key **Sensitive**. |
| `BAR10_ACCESS_TOKENS` | Comma-separated access codes, used only when Supabase isn't set. |
| `STRIPE_SECRET_KEY` | A restricted Stripe key that can read Events, to confirm purchases. |
| `STRIPE_COACH_PAYMENT_LINKS` | Payment Link ids (`plink_...`) that sell the coach. Other Bar10 sales never issue codes. |
| `RESEND_API_KEY`, `CODE_EMAIL_FROM` | To email the code. Without them the code is saved in Supabase but not sent. |
| `RATE_LIMIT_PER_HOUR` | Per-code limit, default 60. |
| `PORT` | Default 8787. |

Endpoints: `GET /health`, `POST /v1/hint`, `POST /v1/grade`, `POST /v1/stripe-webhook`. Model `claude-opus-5-5` with structured
JSON output, low effort for hints and medium for grading.

For a hosted API, add its `https://` origin in Settings; the extension asks Chrome for permission to reach it.

## Host it on Vercel

The coach is live as the Vercel project **bar10-lsat-coach** at `https://bar10-lsat-coach.vercel.app`
(health check: `/health`). The extension uses that address by default (`extension/config.js`, and the
origin is in `host_permissions`).

It was deployed from the files in `server/`, because Vercel's GitHub app can't see this repo yet. So a
push here does not redeploy it; redeploy from Vercel or connect the repo there (Root Directory `server`).

Environment variables (Settings > Environment Variables, Production):

- `ANTHROPIC_API_KEY`: Bar10's Claude API key. Mark it **Sensitive**.
- `BAR10_ACCESS_TOKENS`: comma-separated access codes, one per student. Until this is set, every coaching request is refused.

Redeploy after changing either, because Vercel only applies them to new deployments.

`api/health.js`, `api/v1/hint.js` and `api/v1/grade.js` wrap the same handler as `server.js`, and
`vercel.json` maps the public paths to them. The hourly limit is kept per warm instance, which is
fine for a pilot; move it to a shared store (for example Upstash Redis) before a wide launch.

## Student access codes

Codes live in the Supabase table `lsat_coach_codes` (create it with `supabase/lsat_coach_codes.sql`).

- **Paid students:** in Stripe, add a webhook to `https://bar10-lsat-coach.vercel.app/v1/stripe-webhook`
  for `checkout.session.completed`. When someone buys through a Payment Link listed in
  `STRIPE_COACH_PAYMENT_LINKS`, the coach confirms the event with Stripe, saves one code for that
  checkout and emails it to the buyer. A retried webhook never makes a second code.
- **By hand:** in Supabase's table editor, insert a row with just the student's email. The code fills itself in.
- **Turn a code off:** set `active` to false. It stops working within a minute, with no restart.

## Store screenshots

The Chrome Web Store wants 1 to 5 screenshots at 1280 x 800. With the extension loaded:

1. Set the Chrome window to about 1280 x 800 and open the side panel next to a plain page.
2. Paste `store/sample-question.txt` (an original Bar10 item, not an official LSAT question) and click **Read question**.
3. Capture: the question typed with its method; the Retrieval Lock fields filled in; a hint; the grade; the Review tab.

`store/privacy-policy.html` is the privacy policy page to publish on bar10prep.com.

## Tests

```
npm test
```

Covers question parsing, type detection, the review ladder, Mistake DNA stats, the practice-mode
grade, the API request shape, access codes, the rate limit, refusals and bad input (Claude is mocked).

## Not done yet (needs a decision)

- Host the API and set the key; connect access codes to paid Bar10 accounts.
- Chrome Web Store developer account, listing and publishing.
- Tune the 85/60 verdict thresholds with real students.

## Privacy and content

Question text stays in the browser and goes to the Bar10 API only when the student asks for a
hint or a grade. The extension never reads pages on its own or scrapes practice sites.
