# Stage 2 Notes — Database and Profiles

Status: **implemented; verification green in the build environment;
device verification pending on the user's Galaxy S24+** (persistence,
export/import round-trip, encrypted backup timing). Stage 1 device
verification passed on 2026-12-21 (see STAGE-1-NOTES.md); the first
real build (EAS/local) is still pending.

## What was built

- **`packages/core`** — domain entities + Zod schemas (Profile,
  Preference, Device, ProfileCollection), UUIDv7 generation/validation
  (D6, RFC 9562, randomness injected), DatabaseDriver + RandomBytes
  ports. Pure TypeScript.
- **`packages/db`** — SQLite schema v1 (`profile`, `device`,
  `preferences`, `schema_meta` + indexes), forward-only migrations
  tracked by `PRAGMA user_version` (each in its own transaction,
  downgrade/newer-DB guard), typed raw-SQL repositories with injected
  driver (D5), snapshot export, transactional merge/replace import
  apply, integrity check.
- **`packages/profile`** — `.studyprofile` format v1 (D7): ZIP bundle
  (`manifest.json` + `manifest.sha256` + `profile.json`), SHA-256 per
  collection, format/schema versioning, compact vs full export kinds,
  import inspection with zip-safety limits (entry allowlist, size
  caps, traversal rejection), merge preview counts, corrupted /
  unsupported-version rejection with typed error codes.
- **Encryption (D8) — implemented, not deferred.** Optional password
  encryption for full backups: whole inner ZIP encrypted with
  AES-256-GCM (`@noble/ciphers`), key derived with Argon2id
  (`@noble/hashes`, OWASP parameters m=19 MiB, t=2, p=1), salt/nonce/
  parameters in an unencrypted outer header; scrypt headers accepted
  on read as fallback. Pure JS, Expo Go compatible, no hand-rolled
  cipher. Wrong password fails GCM authentication cleanly. Node
  benchmark: ~0.5 s per derivation; **Hermes/S24+ timing still to be
  measured on device** before the parameters are considered frozen.
- **`apps/mobile`** — expo-sqlite driver adapter (WAL + foreign keys,
  exclusive transactions), profile service (composition), Profiles
  screen (create/list/select/delete, export compact/full/encrypted
  via share sheet, import via document picker with preview +
  merge/replace, password prompt for encrypted files), home link,
  active-profile locale persisted in SQLite and restored on launch.
  All strings via i18n (pt-BR/en-US parity), theme tokens throughout.

Deliberately **not** built (later stages): content/learning/planning
tables and collections, dashboard, settings system, AI, SecureStore,
notifications, Windows. Compact vs full currently carry the same
Stage 2 collections (history collections arrive with Stages 5/7);
the kinds, manifest, and encryption rule are already enforced.

## Versions added

| Package | Version | Why |
|---|---|---|
| expo-sqlite | ~58.0.19 | Android SQLite driver |
| expo-file-system | ~58.0.18 | write/read .studyprofile files |
| expo-sharing | ~58.0.24 | export share sheet |
| expo-document-picker | ~58.0.5 | import file picker |
| expo-crypto | ~58.0.9 | secure random bytes (IDs, salt, nonce) |
| zod | ^4.6.7 | boundary validation (core/profile/mobile) |
| fflate | ^0.8.4 | pure-JS ZIP (Hermes + Tauri) |
| @noble/ciphers | ^2.5.0 | AES-256-GCM |
| @noble/hashes | ^2.5.1 | Argon2id, scrypt, SHA-256 |

## Verification performed

- `pnpm install --frozen-lockfile` (lockfile regenerated; workspace
  EPERM chown quirk on final write, install completes).
- `pnpm run typecheck` — green, 6/6 packages (strict TS).
- `pnpm run lint` — green, 6/6 (incl. no-hardcoded-UI-strings).
- `pnpm run test` — green, 6/6 packages, **31 tests**: core 3
  (UUIDv7 validity/ordering/uniqueness, schema), db 9 (migrations
  from empty + v1 fixture, newer-DB refusal, future-migration
  mechanism, CRUD/soft-delete/preferences, transaction rollback,
  merge insert/newer-wins/tombstone, replace + snapshot round-trip,
  failed-import atomicity — all on real in-memory SQLite via
  node:sqlite behind the driver port), profile 8 (compact + full
  round-trip, corruption rejection, encrypted round-trip, wrong/
  missing password, compact-encryption refusal, merge preview),
  i18n 6, theme 5. Mobile: no unit tests yet.
- `expo config` — sdkVersion 58.0.0, package `app.studyplatform`,
  minSdk 29. `expo export --platform android` — succeeded
  (3.8 MB Hermes bundle), proving Metro resolution of the new
  packages and Expo modules.

## Not verified (honest limits)

- **Not run on the Galaxy S24+ yet**: SQLite persistence across
  restarts, share-sheet export, document-picker import, and Argon2id
  unlock time in Hermes all need the device test below.
- Pre-migration automatic DB backup copy (DATABASE.md proposal) not
  implemented in Stage 2 — only one migration exists; add before the
  first schema change that ships to an installed build.
- Replace-mode automatic safety snapshot (STUDYPROFILE_FORMAT.md
  proposal) not implemented; replace asks for explicit choice in UI
  and is transactional, but there is no automatic pre-replace backup.
- Semantic duplicates (same name, different id) are not auto-merged,
  per spec; preview counts only.

## How Gabriel tests on the Galaxy S24+

Via the tunnel link (parent restarts the dev server) in Expo Go:

1. Home → **Meus perfis** → create a profile with your name.
2. Close and reopen the app: the profile must still be there
   (SQLite persistence), marked **Ativo**.
3. Settings → switch to English, close/reopen: language must persist.
4. Profiles → **Backup completo com senha** (set a password) → share
   the file to yourself (e.g. save to Files/Drive/WhatsApp).
5. Delete the profile, then **Importar .studyprofile**, pick the
   file, enter the password, check the preview, choose **Substituir** (replace — merge keeps the
   newer local deletion tombstone by design): the profile must come back.
6. Try importing again with a wrong password: clean error, no change.
7. Note how long step 5's unlock takes (Argon2id on Hermes).

## Device bugfix (2026-12-21, Galaxy S24+ / Expo Go SDK 58)

Device test result: everything worked except importing the encrypted
backup, which showed the generic error ("Algo deu errado. Nada foi
alterado."). Root causes found by audit (screenshot showed the
password field empty and no profiles listed):

1. **Unlock card had no password input.** The "needs password" card
   rendered only a label and buttons; the password state came from
   the export field, which is empty after an app restart. Unlock was
   attempted with an empty password. Fixed: the unlock card now has
   its own secure password input (same state, auto-focus).
2. **Typed file errors could be masked as generic.** The screen
   relied solely on `instanceof ProfileFileError`; extending `Error`
   can break `instanceof` under Hermes/Babel transpilation, turning
   `PASSWORD_REQUIRED`/`WRONG_PASSWORD`/`CORRUPTED` into the generic
   message. Fixed: `Object.setPrototypeOf` in the error constructor
   plus duck-typing by `name`/`code` in the screen, `console.error`
   logging, and a `[dev]` code/message detail appended to the alert
   in development builds.
3. Hardening while in the area: KDF parameters from the untrusted
   encryption header are now bounded before derivation (hostile
   headers reject as typed `CORRUPTED` instead of forcing huge
   allocations or untyped noble errors), and picked-file reading
   falls back to the legacy base64 `readAsStringAsync` if the SDK 58
   `File.bytes()` rejects an unexpected picker URI shape.
4. Regression tests: Hermes-like round-trip without
   TextEncoder/TextDecoder/atob/btoa, hostile KDF header, error
   prototype chain, base64 fallback decoder. Note on retest: after
   deleting a profile, **merge** keeps the newer local tombstone by
   design — use **Substituir (replace)** to restore a deleted
   profile from backup.
