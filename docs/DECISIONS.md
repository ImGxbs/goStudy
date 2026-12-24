# Decisions

**Approved 2026-12-21:** the user approved the recommendations below (D1-D15), D14 (app name + Android package id) was resolved by the user on 2026-12-22: **goStudy**, package `app.gostudy` (Stage 9). Deferred evaluations inside D9/D12/D15 remain scheduled for their stages as written. "Blocks" = the stage that cannot start (or cannot finish) without the decision.

## Summary

| ID | Decision | Recommendation (Proposed) | Blocks |
|---|---|---|---|
| D1 | Monorepo tooling | pnpm workspaces + Turborepo | Stage 1 |
| D2 | Navigation library | Expo Router | Stage 1 |
| D3 | State management | Zustand for UI state; SQLite/repositories as data truth; no server-state library | Stage 1 |
| D4 | Styling approach | Token-driven StyleSheet + small in-house component set | Stage 1 (tokens), 3 (components) |
| D5 | DB access layer | Typed repositories over raw SQL, injected driver | Stage 2 (design), 1 (package boundary) |
| D6 | ID format | UUIDv7 | Stage 2 |
| D7 | `.studyprofile` container | ZIP bundle + manifest + per-collection JSON + SHA-256 | Stage 2 |
| D8 | Backup encryption | AES-256-GCM + Argon2id (scrypt fallback), parameters in header | Stage 2 |
| D9 | Spaced repetition algorithm | FSRS (evaluate) vs SM-2 (simpler) — decide with data fields covering both | Stage 5 |
| D10 | YouTube API key model | Manual links baseline; optional BYOK search — **resolved: BYOK search shipped in the pre-Stage 8 discovery step** | Stage 4 → discovery step |
| D11 | i18n library + first-run locale | i18next; pt-BR default per planning (no device-locale override) | Stage 1 |
| D12 | AI provider order | Evaluate Gemini vs OpenRouter at Stage 6; both adapters if feasible | Stage 6 |
| D13 | Build path | EAS Build primary + proven local Gradle build | Stage 1 (setup), 9 (release) |
| D14 | App name + Android package id | **Resolved 2026-12-22: goStudy, `app.gostudy`** | Stage 9 (store identity) |
| D15 | License, min Android version, test/lint tooling | Apache-2.0 (unconfirmed); Android 10+; Vitest/Jest + RNTL + ESLint/Prettier | Stage 1 |

## Details

### D1 — Monorepo tooling
Options: pnpm+Turborepo / npm workspaces / Yarn Berry / Nx / single package.
Recommendation: **pnpm + Turborepo** — strict dependency isolation, cached pipelines, matches user's pnpm 9.15.4, documented Expo monorepo support. See [REPOSITORY.md](REPOSITORY.md).

### D2 — Navigation library
Options: Expo Router (file-based, Expo-maintained) / React Navigation (imperative, larger ecosystem) / hand-rolled.
Recommendation: **Expo Router** — first-party, typed routes, deep-linking built in (useful for opening lessons), less boilerplate. Risk: file-based routing conventions must be learned; screens still live in the app package. Windows (Tauri/React) will use its own router; navigation is presentation, not shared domain.

### D3 — State management
Options: Zustand / Redux Toolkit / React Context only / TanStack Query.
Recommendation: **Zustand** for ephemeral UI state (selected subject, filters, timer display); **repositories/SQLite are the data truth** — screens reload from services, no duplicated entity cache. TanStack Query is designed for server state; there is no server, so it adds the wrong mental model. Redux is heavier than needed. Context alone re-renders too broadly for list-heavy screens.

### D4 — Styling approach
Options: token-driven StyleSheet + in-house components / NativeWind / Tamagui / React Native Paper.
Recommendation: **tokens + StyleSheet + small in-house component set** — guarantees fixed hierarchy and MD3+One UI identity, no runtime dependency. See [THEMING.md](THEMING.md).

### D5 — Database access layer
Options: raw SQL typed repositories / Drizzle ORM / WatermelonDB.
Recommendation: **raw SQL repositories with injected driver** — control over FTS5, merge transactions, migrations; identical SQL Android/Windows. See [DATABASE.md](DATABASE.md).

### D6 — ID format
Options: UUIDv7 / ULID / UUIDv4 / auto-increment.
Recommendation: **UUIDv7** — merge-safe uniqueness + time ordering + standard. Auto-increment rejected (breaks cross-device merge). See [DATA_MODEL.md](DATA_MODEL.md).

### D7 — `.studyprofile` container
Options: ZIP bundle / single JSON / SQLite file copy.
Recommendation: **ZIP bundle** with manifest, per-collection JSON, SHA-256 checksums. SQLite copy rejected (schema-coupled, unsafe merge). See [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md).

### D8 — Backup encryption
Options: AES-256-GCM + Argon2id / AES-GCM + scrypt / XSalsa20-Poly1305 (NaCl) + scrypt.
Recommendation: **AES-256-GCM + Argon2id where feasible, scrypt fallback**, parameters in header; must benchmark on Galaxy S24+ in Stage 2 before freezing. XSalsa20-Poly1305 has good pure-JS support (tweetnacl) and is the fallback if AES-GCM in Hermes proves impractical without native modules.

### D9 — Spaced repetition algorithm
Options: FSRS (modern, data-driven scheduling, more parameters) / SM-2 (classic Anki ancestor, simple, well understood).
Recommendation: **evaluate FSRS first in Stage 5**; data model fields cover both, so Stage 2 is not blocked. FSRS needs review history to optimize parameters — defaults work initially. SM-2 is the safe fallback if FSRS implementation/licensing complicates.

### D10 — YouTube API key model
Options: BYOK search + manual links / manual links only / embedded key (rejected: violates no-shared-key, quota abuse).
Recommendation: **manual links baseline + optional BYOK search**; keyless metadata for manual links where terms allow. Re-check YouTube terms/quotas at Stage 4.
**Resolved 2026-12-21:** BYOK YouTube search shipped in the pre-Stage 8 discovery step after re-checking terms/quotas (100 search calls/day bucket, 30-day metadata refresh rule surfaced in Settings); see [DISCOVERY-NOTES.md](DISCOVERY-NOTES.md).

### D11 — i18n library and first-run locale
Options: i18next / react-intl / Lingui / hand-rolled.
Recommendation: **i18next + react-i18next**, resources in `packages/i18n`, key-parity test. First-run locale: planning says pt-BR initial — recommendation is to honor that literally (no device-locale override) unless the user prefers device detection. See [I18N.md](I18N.md).

### D12 — AI provider order
Options: Gemini first / OpenRouter first / both in Stage 6.
Recommendation: decide at Stage 6 start after evaluating current free tiers, structured output, and pt-BR quality; **both adapters if feasible** to prove the abstraction. No shared key under any option.

### D13 — Build path
Options: EAS Build only / local Gradle only / EAS primary + local proven.
Recommendation: **EAS primary (confirmed tech) + local build documented and proven at Stage 9**, so the project is never hostage to a hosted service. Signing keystore backup procedure required.

### D14 — App name and Android package id

**Resolved 2026-12-22 (Stage 9):** the user chose the name direction
"Algo como goStudy seria interessante"; final app name **goStudy**,
Android package id **`app.gostudy`**, version 1.0.0 / versionCode 1,
scheme `gostudy`, slug `gostudy`. The internal monorepo scope
`@study-platform/*` and the `.studyprofile` format are intentionally
unchanged: they are invisible to users, and renaming them would churn
every import and risk profile-file compatibility for zero user value.
Profile files exported by the pre-rename app (appVersion 0.1.0) still
import — covered by a regression test in `packages/profile`.

### D15 — License, minimum Android, quality tooling
- License: **Apache-2.0** appeared in earlier imported context but is **not in the planning** — confirm or change before any publication. No publication without explicit permission regardless.
- Minimum Android version: **Proposed Android 10 (API 29)+** — covers modern devices (Galaxy S24+ is far above), keeps Expo/SQLite/notification APIs sane. Lower only with a reason.
- Testing/lint/format: **Proposed** Vitest or Jest for unit/integration (decide by Expo/RN compatibility in Stage 1), React Native Testing Library for components, ESLint + Prettier, TypeScript strict. Maestro/Detox for device E2E evaluated at Stage 9. See [QUALITY.md](QUALITY.md).

## Explicitly rejected (recorded so they are not re-litigated silently)

- Mandatory account/backend/cloud sync — contradicts planning principles.
- Embedded shared API keys (AI or YouTube) — confirmed prohibition.
- Auto-increment IDs — break merge.
- Vector clocks for merge — over-engineering for single-user manual transfer.
- Themes altering hierarchy/navigation — confirmed prohibition.
- Hardcoded UI strings — confirmed prohibition.
