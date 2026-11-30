import { supabase } from '$lib/supabase';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface MemberLink {
  auth_user_id: string;
  username: string;
  is_primary: boolean;
  email: string | null;
  linked_at: string;
}

/** Kicks off the Google OAuth redirect flow. Resolves once the redirect has started. */
export async function signInWithGoogle(redirectPath = '/login') {
  const redirectTo = `${window.location.origin}${redirectPath}`;
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
}

/** Email/password signup, no confirmation email required (configured in Supabase). */
export async function signUpWithEmail(email: string, password: string, fullName: string) {
  return supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } },
  });
}

export async function signInWithEmail(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}

export async function signOut() {
  await supabase.auth.signOut();
}

/** Returns the current Supabase auth session, if any. */
export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

/** All member usernames this Google/email account has claimed (possibly several, for the
 *  "same person, multiple historical WhatsApp display names" case). Empty if none yet. */
export async function getMemberLinks(authUserId: string, client: SupabaseClient = supabase): Promise<MemberLink[]> {
  const { data, error } = await client
    .from('member_links')
    .select('*')
    .eq('auth_user_id', authUserId);
  if (error || !data) return [];
  return data as MemberLink[];
}

/**
 * Finds a pre-existing member_links row by email and re-points it at a new
 * auth_user_id, rather than inserting a new row. Needed because a sign-in
 * that lands on a different auth backend (for example, the shared-login
 * cutover) gives the same person a brand-new id; without this, their old row
 * still holds their username (which is UNIQUE table-wide), and they'd be
 * wrongly told their own name is "taken by someone else".
 * Re-keys every row under that email (a person can have linked more than one
 * historical username), returning the re-keyed rows, or [] if none matched.
 *
 * Safe ONLY because a dedicated RLS policy (see MIGRATION_member_links_firebase.sql,
 * step 2b) checks `email` against Supabase's own verified JWT claim, not
 * against the `email` argument here. The argument is a convenience filter,
 * not what makes this safe: without that policy, this would let anyone who
 * knows another member's email re-key that member's row onto their own
 * account and steal their claimed username.
 */
export async function relinkMemberByEmail(
  newAuthUserId: string,
  email: string,
  client: SupabaseClient = supabase
): Promise<{ data: MemberLink[]; error: string | null }> {
  const { data, error } = await client
    .from('member_links')
    .update({ auth_user_id: newAuthUserId })
    .eq('email', email)
    .select();
  if (error) return { data: [], error: error.message };
  return { data: (data ?? []) as MemberLink[], error: null };
}

/**
 * One-time claim: link this account to one or more existing member usernames.
 * `usernames` must include `primaryUsername`. Each username has a UNIQUE
 * constraint across the whole table, so if someone else already claimed one
 * of these, the whole batch fails with a Postgres unique-violation
 * (error.code === '23505'). The caller should re-check availability and retry.
 */
export async function linkMembers(
  authUserId: string,
  usernames: string[],
  primaryUsername: string,
  email: string | null,
  client: SupabaseClient = supabase
) {
  const rows = usernames.map(username => ({
    auth_user_id: authUserId,
    username,
    is_primary: username === primaryUsername,
    email,
    linked_at: new Date().toISOString(),
  }));
  return client.from('member_links').insert(rows);
}

/** Removes every member-name claim for this account, so the login screen's
 *  picker shows again instead of auto-redirecting to the previously-picked
 *  identity. Does not touch historical quiz data (questions/sessions) - only
 *  the account->username link. */
export async function unlinkAllMembers(authUserId: string, client: SupabaseClient = supabase) {
  // .select() so the caller can tell a real 0-row match (nothing to delete)
  // apart from RLS silently filtering the delete to 0 rows with no error -
  // Postgres/PostgREST don't surface the latter as an error at all.
  return client.from('member_links').delete().eq('auth_user_id', authUserId).select();
}

/** Usernames already claimed by anyone; the picker should exclude these. */
export async function getClaimedUsernames(client: SupabaseClient = supabase): Promise<Set<string>> {
  const { data, error } = await client.from('claimed_usernames').select('username');
  if (error || !data) return new Set();
  return new Set(data.map((r: { username: string }) => r.username));
}
