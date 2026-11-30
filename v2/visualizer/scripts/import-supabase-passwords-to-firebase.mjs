// One-time migration, run locally, never deployed. Carries over existing
// Supabase email/password accounts to Firebase so those people keep their
// exact password, instead of setting a new one on first shared-login sign-in.
//
// Google-sign-in accounts need nothing here: Firebase already recognizes the
// same Google account automatically once both sites share the project.
//
// Usage:
//   1. In the Supabase SQL editor, run:
//        select id, email, encrypted_password, email_confirmed_at
//        from auth.users
//        where raw_app_meta_data->>'provider' = 'email'
//          and encrypted_password is not null;
//      Export the result as supabase-users.csv (columns: id,email,encrypted_password,email_confirmed_at)
//      into this scripts/ directory. Treat that file as a secret: password
//      hashes aren't reversible, but delete it once the import's done.
//   2. Save Pavan's Firebase service-account JSON as scripts/service-account.json
//      (same file the mint-handoff-token function uses). Also not for the repo.
//   3. node scripts/import-supabase-passwords-to-firebase.mjs
//
// Safe to re-run, but not in the way "overwrite" would suggest: importUsers
// never updates an existing uid, a row whose uid already exists just comes
// back as a per-row failure (logged below, nothing crashes). That also means
// a re-run with a CHANGED password hash does NOT update anything; fixing an
// already-imported user's password needs an explicit updateUser call, not
// another pass of this script.

import { readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const serviceAccount = JSON.parse(readFileSync(new URL('./service-account.json', import.meta.url)));
const app = initializeApp({ credential: cert(serviceAccount) });

const rows = parse(readFileSync(new URL('./supabase-users.csv', import.meta.url)), {
  columns: true,
  skip_empty_lines: true,
});

const users = rows
  .filter((r) => r.encrypted_password && r.email)
  .map((r) => ({
    // A fresh uid, not the old Supabase uuid: member_links re-keys by email
    // on first sign-in regardless, so nothing needs the old id preserved.
    uid: `imported-${r.id}`,
    email: r.email,
    emailVerified: true,
    passwordHash: Buffer.from(r.encrypted_password, 'utf8'),
  }));

if (users.length === 0) {
  console.log('No rows to import (check the CSV has an encrypted_password column with values).');
  process.exit(0);
}

console.log(`Importing ${users.length} users...`);
const result = await getAuth(app).importUsers(users, {
  hash: { algorithm: 'BCRYPT' },
});

console.log(`${result.successCount} imported, ${result.failureCount} failed`);
if (result.failureCount > 0) {
  for (const err of result.errors) {
    console.log(`  row ${err.index} (${users[err.index].email}): ${err.error.message}`);
  }
}
