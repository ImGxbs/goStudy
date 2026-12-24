# Security and Data Integrity

Confirmed: database in private app storage; OS protection mechanisms; secure API key storage (Expo SecureStore); input validation; transactions for important operations; controlled migrations; integrity verification; protection against invalid imports; optional encryption for full backups; no mandatory authentication or remote synchronization.

## Threat model (local-first reality)

The app holds study data, not financial credentials. Realistic threats, in order:

1. **Data loss** — corrupted database, failed migration, bad import, lost device. (Highest impact; mitigated by backups, transactions, pre-migration/pre-replace snapshots.)
2. **Malicious/corrupt profile files** — a `.studyprofile` from an untrusted source attempting zip bombs, path traversal, oversized payloads, or schema abuse.
3. **API key leakage** — keys in exports, logs, screenshots, or plain storage.
4. **Device access** — someone with the unlocked phone. OS lock is the primary defense; the app adds no mandatory auth (planning). Optional app lock is **not** in the planning — future decision only if the user asks.
5. **Network exposure** — only during explicit AI/video-discovery actions; HTTPS only.

## Storage

- SQLite database and local snapshots: private app storage only (Android sandbox / Windows app-data). Never shared/external storage, never world-readable.
- API keys (AI providers, YouTube if BYOK): Expo SecureStore on Android; OS credential store on Windows. Keys are **never** written to SQLite, preferences, `.studyprofile` files, logs, or error reports.
- No secrets in the repository; no embedded shared API keys of any kind (confirmed).

## Input validation

- Zod schemas at every boundary: UI forms, DB rows, profile import, AI responses, video API metadata.
- Length/count limits on user content fields (**Proposed** concrete limits in Stage 2/4 schemas) to prevent pathological records breaking export/merge.
- Markdown in notes (if adopted) rendered with a safe renderer: no raw HTML, no script execution, external links open outside the app with user action.

## Import safety (`.studyprofile`)

- Validate before writing anything: container structure, entry allowlist (no absolute paths, no `..`, no unexpected entries), per-entry and total uncompressed size caps, manifest Zod validation, per-collection SHA-256 checksums, record-level Zod validation.
- Preview before apply; apply in a single transaction; post-import integrity checks. Any failure leaves the existing database untouched.
- Encrypted backups: AES-256-GCM authentication failure = wrong password or corruption; never partially decrypt/import. See [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md).
- Imported URLs (lessons) are data, not code: opening them is an explicit user tap, handed to the OS/browser.

## Backup encryption

- Optional, full backups only (planning). Password-derived key (Argon2id/scrypt — D8), AES-256-GCM, unique salt per file, parameters in the file header.
- UI must state: forgotten password = unrecoverable backup. No escrow, no backdoor.
- Encryption protects the file at rest/in transit; it does not authenticate the sender.

## Network

- HTTPS only; certificate validation by platform defaults (no custom trust bypass).
- Requests only on explicit user action (AI generation, video search/metadata, key test). No background sync, no telemetry, no analytics SDKs.
- Error messages never echo API keys or full request headers.

## Integrity and recovery

- Pre-migration database backup and pre-replace snapshot (**Proposed**, see [DATABASE.md](DATABASE.md) and [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md)).
- Diagnostics: integrity check, foreign-key check, database size, schema/format versions — visible in settings (**Proposed**).
- Full erase flow: explicit, confirmed, removes database, snapshots, and secure-storage keys.

## Out of scope

- Multi-user accounts, remote auth, cloud sync, end-to-end encrypted sync — excluded by planning principles.
- DRM/content protection for lessons — the app organizes links/metadata; playback stays on the original platform.
