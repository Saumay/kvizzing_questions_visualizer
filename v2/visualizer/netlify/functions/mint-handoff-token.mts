import type { Context } from '@netlify/functions';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

/**
 * Mints a Firebase custom token for whoever just signed in on Pavan's
 * gauntlet-site, so our /login can establish its own local session for the
 * same account via signInWithCustomToken. Runs on OUR infrastructure (free
 * Netlify Functions), not Pavan's, since his Firebase project isn't on a
 * paid plan and Cloud Functions require one.
 *
 * GAUNTLET_FIREBASE_SERVICE_ACCOUNT must be set in Netlify's own environment
 * variables (Site settings -> Environment variables), never committed to the
 * repo: the full JSON key Pavan generates once in the Firebase console
 * (Project settings -> Service accounts -> Generate new private key).
 *
 * Security: the uid that gets a token minted for it comes ONLY from
 * verifyIdToken's own decoded result, never from the request body. Anyone
 * can only ever get a token minted for the account they can already prove
 * they are (a valid Firebase ID token for it); this never lets someone
 * mint a token for an arbitrary other uid.
 */

const ALLOWED_ORIGIN = 'https://kvizzing-gauntlet.web.app';

function firebaseApp() {
  const existing = getApps()[0];
  if (existing) return existing;
  const raw = process.env.GAUNTLET_FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('GAUNTLET_FIREBASE_SERVICE_ACCOUNT is not set');
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}

function corsHeaders(origin: string | null): Record<string, string> {
  // On a mismatch, omit Allow-Origin entirely rather than echoing back the
  // literal string 'null': some browser contexts (sandboxed iframes, opaque
  // origins) send a real `Origin: null` header, which would then pass the
  // browser's CORS check against that literal value.
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (origin === ALLOWED_ORIGIN) headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
  return headers;
}

export default async (req: Request, _context: Context) => {
  const headers = corsHeaders(req.headers.get('origin'));

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
  }

  let idToken: unknown;
  try {
    ({ idToken } = await req.json());
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400, headers });
  }
  if (typeof idToken !== 'string' || !idToken) {
    return new Response(JSON.stringify({ error: 'Missing idToken' }), { status: 400, headers });
  }

  let auth;
  try {
    auth = getAuth(firebaseApp());
  } catch (err) {
    // A setup problem (missing/malformed env var), not a bad sign-in: log it
    // server-side so a misconfiguration doesn't just look like every session
    // is invalid with nothing to go on, but never expose details to the caller.
    console.error('mint-handoff-token: app init failed', err);
    return new Response(JSON.stringify({ error: 'Not set up yet' }), { status: 500, headers });
  }

  try {
    const decoded = await auth.verifyIdToken(idToken);
    const token = await auth.createCustomToken(decoded.uid);
    return new Response(JSON.stringify({ token }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid or expired sign-in' }), { status: 401, headers });
  }
};
