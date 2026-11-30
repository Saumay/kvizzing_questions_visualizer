-- Run once in the Supabase SQL editor to back the new /qotd signup page.
-- Mirrors the existing session_saves / question_likes tables: username is
-- whatever the client's current session context holds, no JWT-to-username
-- binding, consistent with how the rest of this app already trusts that
-- value (see src/lib/auth.ts member_links for the one place that's locked
-- down, which this does not need since anyone signed in may host QOTD).

create table if not exists qotd_signups (
  id bigint generated always as identity primary key,
  date date not null,
  username text not null,
  created_at timestamptz not null default now(),
  unique (date, username)
);

alter table qotd_signups enable row level security;

create policy "qotd_signups are publicly readable" on qotd_signups
  for select using (true);

create policy "signed-in users can sign up for a date" on qotd_signups
  for insert to authenticated with check (true);

create policy "signed-in users can cancel a signup" on qotd_signups
  for delete to authenticated using (true);
