import { createClient } from '@supabase/supabase-js';
import { firebaseAuth } from './firebase';

const SUPABASE_URL = 'https://agquxbdhrvqisjgljrhm.supabase.co';
const SUPABASE_KEY = 'sb_publishable_kTrC7PoqosRc7jjcCgp-Rg_4IZ--0ZF';

/**
 * A second client, used only by the shared-login flow. Requires the
 * `kvizzing-gauntlet` Firebase project to be registered as a Third-Party Auth
 * integration in the Supabase dashboard first (see the migration spec).
 *
 * Kept separate from `supabase` on purpose: once a client is given
 * `accessToken`, it stops managing its own session, so it can't also serve
 * the existing native-Supabase sign-in path. The rest of the app keeps using
 * `supabase` unchanged until the shared-login flow is fully rolled out.
 */
export const supabaseFirebase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  accessToken: async () => (await firebaseAuth.currentUser?.getIdToken()) ?? null,
});
