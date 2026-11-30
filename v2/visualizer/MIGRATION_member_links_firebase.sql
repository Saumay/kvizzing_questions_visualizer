-- Run in the Supabase SQL editor, in order, each step checked before the next.
-- Rollout step 1 (see the spec doc): this alone is zero user-facing, since
-- `text` holds the existing uuid strings unchanged. Nothing here depends on
-- the login UI switching over, which happens separately, later.

-- Step 0: see what you're rewriting. auth.uid() only appears in policies
-- that need the auth.jwt() rewrite below; note each policy's name, table,
-- and whether it's permissive (see step 2b: it only works stacked alongside
-- the existing policies if every UPDATE policy here is permissive, the
-- default -- a `restrictive` one would AND instead of OR, and block it).
select schemaname, tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where tablename in ('member_links', 'claimed_usernames')
order by tablename, policyname;

-- Step 1: widen the column. Firebase uids aren't UUID-shaped, so the column
-- (and anything comparing against it) can no longer be `uuid`.
alter table member_links
  alter column auth_user_id type text using auth_user_id::text;

-- Step 2: for EVERY policy step 0 listed whose qual/with_check calls
-- auth.uid(), replace it with (auth.jwt() ->> 'sub'). auth.uid() casts its
-- argument to uuid and errors outright on a Firebase uid; the raw jwt claim
-- read as text works for both a Supabase-native uuid string and a Firebase
-- uid, so this is safe to do before any login code changes.
--
-- Example shape, with the real policy name and clause from step 0:
--
-- alter policy "<policy name from step 0>" on member_links
--   using ( auth_user_id = (auth.jwt() ->> 'sub') );
--   -- add `with check ( ... )` too if step 0 showed one.

-- Step 2b: the username-lock fix needs its OWN policy, separate from
-- ordinary ownership. A returning user's re-key (auth.ts's
-- relinkMemberByEmail) updates a row whose auth_user_id is still the OLD
-- id, by definition not the caller's -- so the normal "you can touch your
-- own row" policy from step 2 can never allow it; that update would
-- silently affect 0 rows forever, and the username-lock bug would persist.
--
-- Do NOT fix this by trusting a client-supplied email instead: never gate
-- this on a value the client sends, only on the email Supabase itself
-- verified inside the signed JWT. Anything else lets someone who merely
-- knows another member's email address re-key that member's row onto their
-- own account and steal their claimed username.
create policy "relink member_links by verified email" on member_links
  for update
  using ( email = (auth.jwt() ->> 'email') )
  with check ( email = (auth.jwt() ->> 'email') );

-- Step 3: confirm nothing broke. A native Supabase sign-in should still see
-- and manage its own member_links row exactly as before.
select auth_user_id, username, email from member_links limit 5;
