# Architecture

## Confirmed foundations

- Android first: React Native + Expo + TypeScript, Expo SQLite, Expo SecureStore, Zod, EAS Build.
- Windows later (Stage 12): Tauri 2 + React + TypeScript + SQLite, reusing business logic, data models, validation schemas, and shared services.
- Offline-first / local-first: SQLite on the device is the single source of truth. No mandatory backend, account, or cloud sync.
- Online AI (BYOK) in the first Android version; local AI later behind the same provider interface.
- Themes change appearance only; navigation and hierarchy are fixed.
- UI pt-BR by default, en-US supported; no hardcoded UI strings; code/docs in English.

## Layers

```
┌─────────────────────────────────────────────────────────┐
│ Apps (platform shells)                                  │
│  apps/mobile (Expo/RN, Android)                         │
│  apps/desktop (Tauri 2 + React, Windows — Stage 12)     │
├─────────────────────────────────────────────────────────┤
│ Presentation                                            │
│  Screens, navigation, components (per-app, themed)      │
├─────────────────────────────────────────────────────────┤
│ Application services (shared)                           │
│  Use cases: organize, practice, review, plan, import…   │
├─────────────────────────────────────────────────────────┤
│ Domain (shared, platform-independent)                   │
│  Entities, rules, spaced repetition, scoring, Zod       │
│  schemas, merge/dedup logic                             │
├─────────────────────────────────────────────────────────┤
│ Ports (interfaces)                                      │
│  Database, file system, secure storage, notifications,  │
│  AI provider, video discovery                           │
├─────────────────────────────────────────────────────────┤
│ Adapters (per platform)                                 │
│  Expo SQLite / Tauri SQLite, SecureStore / OS keyring,  │
│  Expo FileSystem / Tauri fs, Gemini / OpenRouter / …    │
└─────────────────────────────────────────────────────────┘
```

Rules:

- Dependencies point inward/downward only. Domain depends on nothing platform-specific (no React, no Expo, no Tauri, no SQLite driver).
- Screens never talk to SQLite or HTTP directly; they call application services.
- Application services depend on ports (interfaces), never on concrete adapters. Each app wires its own adapters at startup (composition root).
- All data crossing a boundary (DB rows, imported files, AI responses, API responses) is validated with Zod schemas from the domain package before use.

## Proposed package boundaries

> **Proposed** (decision D1/D2 in [DECISIONS.md](DECISIONS.md)): monorepo with shared packages. Package names are proposals; boundaries are the point.

| Package | Contents | Depends on |
|---|---|---|
| `apps/mobile` | Expo app: screens, navigation, Android adapters, composition root | all shared packages |
| `apps/desktop` (Stage 12) | Tauri app: screens, Windows adapters, composition root | all shared packages |
| `packages/core` | Domain entities, Zod schemas, business rules, spaced-repetition and scoring logic, merge/dedup rules, ports (interfaces) | nothing (pure TypeScript) |
| `packages/db` | SQLite schema, migrations, repositories implementing the database port; driver injected per platform | `core` |
| `packages/profile` | `.studyprofile` format: manifest, export, import preview, merge/replace planning, integrity, encryption envelope | `core` |
| `packages/i18n` | Translation resources (pt-BR, en-US), locale formatting helpers, typed keys | `core` (types only) |
| `packages/theme` | Design tokens, theme definitions, token-to-style mapping helpers | nothing |
| `packages/ai` | AI provider port, Gemini/OpenRouter adapters, prompt builders, structured-output validation, future local provider | `core` |
| `packages/ui` (**Proposed, optional**) | Shared React components usable by both RN and React DOM | `theme`, `i18n` |

Notes:

- `packages/ui` is risky: React Native and React DOM components do not share primitives. **Proposed:** start without it in Stage 1; extract only truly shared logic (hooks, view models) into `core` or a `packages/presentation` if duplication actually appears. Revisit at Stage 12, not before.
- `packages/db` must not import `expo-sqlite` directly. It receives a minimal driver interface (`exec`, `run`, `query`, `transaction`) so the same schema/migrations/repositories run on Expo SQLite (Android) and the Tauri SQLite plugin (Windows). See [DATABASE.md](DATABASE.md).
- `packages/profile` must not import file-system APIs; it works on bytes/streams provided by adapters. See [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md).
- `packages/ai` adapters perform HTTP; the port and validation live platform-independently. API keys never enter `core` or the database; they are read from secure storage by the app and passed to the adapter per call. See [AI.md](AI.md), [SECURITY.md](SECURITY.md).

## Offline-first data flow

1. UI action → application service → domain validation (Zod) → repository write to SQLite inside a transaction.
2. Reads come from SQLite only. There is no network cache to invalidate and no server state to reconcile; the local database is authoritative.
3. External data enters only through explicit user actions:
   - Video discovery (online search) → metadata saved locally; playback opens the original platform.
   - AI generation (online) → response validated → preview/edit → only then saved locally.
   - Profile import → integrity/version check → preview → merge or replace inside one transaction.
4. Derived data (statistics, streaks, recommendations) is computed from local records (attempts, reviews, sessions), never stored as the only copy of truth. Cached aggregates are allowed only if recomputable.

Consequences: the app is fully functional in airplane mode except video discovery, online AI generation, and opening external videos — exactly as the planning requires.

## Platform adapters

| Port | Android adapter (confirmed tech) | Windows adapter (Stage 12) |
|---|---|---|
| Database | Expo SQLite | Tauri SQLite plugin (**Proposed**) |
| Secure storage | Expo SecureStore | OS credential store via Tauri (**Proposed**) |
| Files (import/export) | Expo FileSystem + DocumentPicker + Sharing | Tauri fs + dialog plugins (**Proposed**) |
| Notifications | Expo Notifications (**Proposed**, Stage 7) | Tauri notification plugin (**Proposed**) |
| AI provider | HTTPS to Gemini/OpenRouter (BYOK) | Same adapters; local provider added Stage 11 |
| Video discovery | YouTube Data API (key model open, D10) | Same |

## Cross-cutting rules

- **IDs and timestamps** are generated in `core` (see [DATA_MODEL.md](DATA_MODEL.md)) so both platforms produce merge-compatible records.
- **Errors** are typed domain errors with i18n keys, not raw exception strings shown to the user.
- **Logging** is local only; no analytics/telemetry dependency (independence principle). **Proposed:** structured local log with export-for-support only if the user asks.
- **Feature growth** follows the roadmap: a package may exist as an empty boundary before its stage only if Stage 1 foundation explicitly includes it; otherwise it is created in its own stage.
