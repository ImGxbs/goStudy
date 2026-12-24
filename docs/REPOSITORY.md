# Repository Organization

## Status

Stage 0 is documentation only. This document proposes the repository layout that Stage 1 would create. Nothing here exists yet except `README.md` and `docs/`.

## Monorepo tooling — Proposed (D1)

The planning requires shared logic/models/validation between Android (Expo) and Windows (Tauri), which strongly implies a monorepo, but does not name tooling.

**Proposed: pnpm workspaces + Turborepo.**

- Rationale: pnpm is strict about undeclared dependencies (catches boundary violations early), fast, and disk-efficient; Turborepo gives cached, ordered `test`/`typecheck`/`lint` pipelines across packages; both work with Expo/Metro with documented monorepo configuration. This also matches the user's existing environment (pnpm 9.15.4).
- Alternatives: npm workspaces (simpler, weaker isolation), Yarn Berry (PnP friction with Metro), Nx (more power, more complexity than this project needs), single-package app with folders (fails the Windows sharing requirement cleanly).
- Risk to verify in Stage 1: Metro resolution of workspace packages (needs `metro.config.js` watchFolders/nodeModulesPaths) and EAS Build monorepo support (documented, but must be proven with a real build in Stage 1/9).

## Proposed folder tree (from Stage 1 onward)

```
study-platform/
├── README.md
├── docs/                      # Stage 0 documentation (this folder)
├── package.json               # workspace root, scripts only
├── pnpm-workspace.yaml        # Proposed (D1)
├── turbo.json                 # Proposed (D1)
├── tsconfig.base.json         # shared TypeScript config
├── apps/
│   ├── mobile/                # Expo / React Native (Android)
│   │   ├── app.json
│   │   ├── src/
│   │   │   ├── screens/
│   │   │   ├── navigation/
│   │   │   ├── components/
│   │   │   ├── adapters/      # Expo SQLite, SecureStore, files, notifications
│   │   │   └── composition.ts # wires adapters into services
│   │   └── assets/
│   └── desktop/               # Stage 12 only: Tauri 2 + React (Windows)
├── packages/
│   ├── core/                  # domain, Zod schemas, rules, ports
│   ├── db/                    # SQLite schema, migrations, repositories
│   ├── profile/               # .studyprofile format
│   ├── i18n/                  # pt-BR / en-US resources, formatting
│   ├── theme/                 # design tokens, themes
│   └── ai/                    # provider port + adapters (Stage 6)
└── tools/                     # Proposed: scripts (checks, fixtures) if needed
```

Packages are created in the stage that first needs them (e.g. `packages/ai` in Stage 6, `apps/desktop` in Stage 12), not all upfront. Stage 1 creates the minimum: workspace root, `apps/mobile`, and the shared packages the foundation actually uses.

## Naming and language

- Code, identifiers, file/folder names, commits, and technical documentation: **English** (confirmed).
- UI strings: only in `packages/i18n` resources, pt-BR default, en-US complete (see [I18N.md](I18N.md)).
- Package names: **Proposed** scope `@study-platform/<name>` (e.g. `@study-platform/core`). Final app name is an open decision (D14); the scope can change before Stage 1 without cost.
- Files: `kebab-case.ts` for modules, `PascalCase.tsx` for components (**Proposed** convention, enforced by lint if adopted).

## Versioning — Proposed

- App version: SemVer (`MAJOR.MINOR.PATCH`) for releases; Android `versionCode` strictly increasing per APK.
- Database schema version and `.studyprofile` format version are **separate** version lines from the app version (see [DATABASE.md](DATABASE.md), [STUDYPROFILE_FORMAT.md](STUDYPROFILE_FORMAT.md)). Conflating them breaks import compatibility.
- Changelog maintained from Stage 9 (first Android version) onward; before that, stage completion notes in `docs/`.

## Git — rules

- No commits, pushes, publishing, or remote operations without explicit user permission (standing rule).
- **Proposed** when Git use is authorized: trunk-based with short-lived stage branches (`stage-1-foundation`, …), one stage per branch, merge only when the stage's acceptance criteria pass.
- `.gitignore` must cover `node_modules/`, `.expo/`, build outputs, `*.db`, and `*.studyprofile` (user data never enters the repository).

## What does not belong in the repository

- User data, exported profiles, API keys, signing keystores, `.env` files with secrets.
- Generated APKs/installers (release artifacts live outside source control).
- The provisional pre-Stage-0 scaffold (archived outside this folder; not a reference implementation).
