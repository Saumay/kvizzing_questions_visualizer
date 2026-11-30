import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

/**
 * Pavan's Gauntlet project. Shared on purpose: signing in here recognizes the
 * same account as signing in on the Gauntlet site, since Firebase pools users
 * per project, not per app. These are public web config values, not secrets.
 */
const firebaseConfig = {
  apiKey: 'AIzaSyB9WTC9Ley7yOp9w8aYGVN_f9BRev1WwfA',
  authDomain: 'kvizzing-gauntlet.firebaseapp.com',
  projectId: 'kvizzing-gauntlet',
  storageBucket: 'kvizzing-gauntlet.firebasestorage.app',
  messagingSenderId: '138829006198',
  appId: '1:138829006198:web:996b47aa4680dbaca76657',
};

export const firebaseApp = getApps()[0] ?? initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
