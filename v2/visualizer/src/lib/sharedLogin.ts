import { signInWithCustomToken } from 'firebase/auth';
import { firebaseAuth } from './firebase';

/**
 * Pavan's shared KVizzing login page. We redirect out to it, it signs the
 * person in against the shared Firebase project, mints a short-lived custom
 * token, and redirects back here with it.
 */
const SHARED_LOGIN_URL = 'https://kvizzing-gauntlet.web.app/sign-in';

const NONCE_KEY = 'kvizzing_shared_login_state';

function randomNonce(): string {
  return crypto.randomUUID();
}

/** Sends the browser to the shared login page. Resolves only on redirect failure. */
export function beginSharedLogin(returnPath = '/login') {
  const nonce = randomNonce();
  sessionStorage.setItem(NONCE_KEY, nonce);
  const returnUrl = `${window.location.origin}${returnPath}`;
  const url = new URL(SHARED_LOGIN_URL);
  url.searchParams.set('return', returnUrl);
  url.searchParams.set('state', nonce);
  window.location.href = url.toString();
}

export type HandoffResult =
  | { status: 'none' } // no handoff in the URL, nothing to do
  | { status: 'success' }
  | { status: 'state_mismatch' } // possible CSRF attempt, or a stale/reused link
  | { status: 'sign_in_failed'; message: string };

/**
 * Looks for `#customToken=...&state=...` in the current URL. Strips the
 * fragment immediately, before anything else, so the token never lingers in
 * the visible URL or browser history, win or lose.
 */
export async function consumeSharedLoginHandoff(): Promise<HandoffResult> {
  const hash = window.location.hash;
  if (!hash.startsWith('#customToken=')) return { status: 'none' };

  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('customToken');
  const state = params.get('state');
  history.replaceState(null, '', window.location.pathname + window.location.search);

  const expectedState = sessionStorage.getItem(NONCE_KEY);
  sessionStorage.removeItem(NONCE_KEY);
  if (!token || !expectedState || state !== expectedState) {
    return { status: 'state_mismatch' };
  }

  try {
    await signInWithCustomToken(firebaseAuth, token);
    return { status: 'success' };
  } catch (err) {
    return { status: 'sign_in_failed', message: err instanceof Error ? err.message : String(err) };
  }
}
