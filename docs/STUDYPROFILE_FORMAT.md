# `.studyprofile` Format

Confirmed requirements: transfers the **full study environment** between Android and Windows; compact export and full backup; import with integrity check, version identification, preview, merge or replace, duplicate prevention, cross-version compatibility, transactional safety; optional password encryption for full backups; format evolves without breaking older files.

This document proposes the concrete format (**Proposed**, decision D7/D8). Stage 2 implements it; the design must be settled in Stage 0 because entity IDs, timestamps, and soft delete (see [DATA_MODEL.md](DATA_MODEL.md)) exist to serve it.

## Container — Proposed: ZIP-based bundle

**Proposed: a ZIP archive** with the `.studyprofile` extension, containing a manifest plus one JSON file per entity collection.

```
gabriel.studyprofile            (ZIP)
├── manifest.json               # format/app/schema versions, export kind, counts, checksums
├── profile.json                # profile + preferences + devices
├── subjects.json
├── topics.json
├── lessons.json
├── playlists.json               # includes items
├── tags.json                    # includes assignments
├── notes.json
├── questions.json               # includes lists
├── attempts.json                # full backup only
├── exams.json                   # full backup only, includes exam questions
├── flashcards.json
├── flashcard_reviews.json       # full backup only
├── tasks.json
├── goals.json
├── study_sessions.json          # full backup only
└── achievements.json            # full backup only
```

Rationale vs. single JSON file:

- Collections can be streamed/parsed independently; preview counts come from the manifest without parsing everything.
- Compression matters: full backups with years of attempts/reviews are highly compressible text.
- Per-file checksums localize corruption; future binary attachments (e.g. note images) fit naturally as extra entries.
- ZIP is readable by standard tools on both platforms — user data stays inspectable, matching the ownership principle.

Costs/risks: needs a ZIP library in React Native (**Proposed:** evaluate `fflate` — pure JS, small, works in Hermes and browser/Tauri; native alternatives add build complexity). ZIP entry names and sizes must be validated on import (zip-bomb / path-traversal protection, see [SECURITY.md](SECURITY.md)).

Alternative considered: single JSON document. Simpler, no dependency, but no compression, all-or-nothing parsing, awkward growth. Rejected for full backups; acceptable only if ZIP proves unreliable on device — to be proven in Stage 2 with a Galaxy S24+ round-trip test.

## Manifest

```json
{
  "magic": "studyprofile",
  "formatVersion": 1,
  "exportKind": "compact | full",
  "exportedAt": "ISO-8601 UTC",
  "appVersion": "x.y.z",
  "schemaVersion": 1,
  "profile": { "id": "…", "displayName": "…" },
  "originDeviceId": "…",
  "collections": {
    "subjects": { "file": "subjects.json", "count": 12, "sha256": "…" }
  },
  "encryption": null
}
```

- `formatVersion` versions the **file format**; `schemaVersion` records the exporting database schema. They evolve independently.
- Every collection file has a SHA-256 checksum in the manifest; the manifest itself is checksummed in a `manifest.sha256` entry (**Proposed**) so tampering with counts/checksums is detectable. This is integrity, not authenticity — anyone can produce a valid file, by design: it is the user's own data.

## Compact export vs. full backup

| Content | Compact | Full backup |
|---|---|---|
| Profile, preferences, devices | ✅ | ✅ |
| Subjects, topics, lessons, playlists, tags, notes | ✅ | ✅ |
| Questions and lists | ✅ | ✅ |
| Flashcards (with scheduling state) | ✅ | ✅ |
| Tasks, goals | ✅ | ✅ |
| Attempts, exams, flashcard reviews | ❌ | ✅ |
| Study sessions, achievements | ❌ | ✅ |
| Tombstones (`deleted_at` records) | ✅ (needed for merge correctness) | ✅ |
| Optional password encryption | ❌ (planning ties encryption to full backups) | ✅ optional |

Compact export = "continue studying on another device". Full backup = "restore everything, including history". Statistics are never exported as truth; they recompute from history after import.

## Optional password encryption — Proposed (D8)

Planning: optional password encryption for full backups.

**Proposed envelope:** encrypt the entire ZIP payload (or each collection file) with **AES-256-GCM**, key derived from the password with **Argon2id** where available, **scrypt** as fallback; salt and KDF parameters stored in an unencrypted outer header so future versions can raise parameters.

Availability caveats to verify in Stage 2 (this is the riskiest portability point):

- React Native/Hermes has no built-in WebCrypto AES-GCM/Argon2. Pure-JS implementations exist but Argon2id in JS is slow/memory-heavy on mobile; scrypt in pure JS is feasible with tuned parameters. Native modules break Expo Go and require development builds/EAS.
- Tauri (Windows) can use Rust crypto crates (AES-GCM, Argon2) easily — but the **same** algorithm/parameters must be implementable on Android, or backups become one-way.
- Therefore: choose parameters that pure-JS Android can handle in acceptable time (target: unlock in ~1–3 s on a Galaxy S24+), prove it with a device test in Stage 2, and only then freeze format v1 encryption.
- Wrong password must fail cleanly (GCM authentication) with a localized message; there is no recovery — UI must say so before encrypting.

## Import flow

1. **Read and validate container:** extension/magic, ZIP structure, entry allowlist, size limits, manifest parse (Zod), checksums.
2. **Version check:** `formatVersion` newer than supported → clear localized error, no partial import. Older → migrate in memory to current shape.
3. **Decrypt if needed:** prompt password, derive key, verify GCM tag.
4. **Preview:** counts per collection (new / updated / unchanged / deleted), profile name, export date/kind, conflicts summary. Nothing written yet.
5. **Choose mode:** merge or replace (below).
6. **Apply in one SQLite transaction.** Any failure rolls back completely; the previous database is untouched.
7. **Post-import:** integrity/foreign-key checks, statistics cache rebuild, FTS rebuild/update.

## Merge rules — Proposed

Identity is the entity `id` (UUIDv7). For each incoming record:

- **Unknown id** → insert (including tombstones).
- **Known id, incoming `updated_at` newer** → update.
- **Known id, incoming older or equal** → keep local.
- **Tombstone vs. live record:** the newer `updated_at` wins; a newer tombstone deletes, a newer live record resurrects (explicit undelete on the other device).
- **Append-only history** (attempts, reviews, sessions): insert unknown ids; never update existing ones.
- **Preferences:** last-writer-wins per key by `updated_at` (**Proposed** per-key timestamps), shown in preview if they differ.
- **Duplicates:** same id = same entity (dedup is structural). Semantically duplicate content with different ids (e.g. "Matemática" created on both devices) is **not** auto-merged in v1; preview may warn about same-name subjects/tags (**Proposed**), and a manual merge tool is a future-stage candidate, not Stage 2 scope.

Known limitation: `updated_at` comparison trusts device clocks. Clock skew can make the "wrong" edit win. Mitigations: preview shows conflict counts, replace mode exists, full backups exist. Vector clocks are over-engineering for single-user manual transfer (**Proposed** rejection, recorded in [DECISIONS.md](DECISIONS.md)).

## Replace rules

- Wipe current user data and import the file as the new environment, in one transaction, after explicit confirmation showing what will be lost (current counts vs. incoming counts).
- **Proposed safeguard:** offer/automatically create a local full-backup snapshot before replace, kept in private storage, restorable from settings. Cheap insurance against the most destructive operation in the app.

## Compatibility

- Importers must read every older `formatVersion` (migrate forward in memory). Exporters always write the current version.
- Unknown collections/fields in a newer minor format are ignored only if `formatVersion` is supported; otherwise refuse. Never silently drop history.
- Collection JSON shapes are defined by Zod schemas in `packages/core`, shared by export, import, and tests.
