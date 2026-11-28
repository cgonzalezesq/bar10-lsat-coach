-- Bar10 Wrong Answer Journal: student access codes.
-- One row per student. The coach reads this table with the service role key,
-- so row level security is on with no policies: nobody else can read it.
--
-- To give a student access by hand: insert a row with just their email; the code fills itself in.
-- To turn a code off: set active to false. It stops working within a minute, no restart needed.

create table if not exists public.lsat_coach_codes (
  code              text primary key default ('bar10-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  email             text,                             -- blank is fine for a hand-made pilot code
  active            boolean not null default true,
  source            text not null default 'manual',   -- 'manual' or 'stripe'
  stripe_session_id text unique,                       -- one code per Stripe checkout
  emailed_at        timestamptz,
  note              text,
  created_at        timestamptz not null default now()
);

create index if not exists lsat_coach_codes_email_idx on public.lsat_coach_codes (lower(email));

alter table public.lsat_coach_codes enable row level security;
-- No policies on purpose. Signed-in app users and visitors get nothing; only the coach's service key can read or write.
revoke all on public.lsat_coach_codes from anon, authenticated;
