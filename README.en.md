[Português](README.md) | **English**

# goStudy

Personal, offline-first, local-first study platform. Android first (installable APK), Windows later. No mandatory backend, account, cloud sync, API-key pasting, or app-store distribution planned: this repository stores Gabriel's personal version. Study data lives on the device (SQLite) and moves between devices only through `.studyprofile` files the user transfers manually.

> The GitHub interface has no native repository language selector, so this repository uses the standard convention: `README.md` is Brazilian Portuguese (primary) and this file, `README.en.md`, is the full English version. Use the links at the top of each file to switch.

## What it does

- **Zero-marking study:** one goal/track choice seeds ready-made subjects, modules, precomputed lesson lines, questions, and flashcards. Tap a subject and its lessons are offered; tap Praticar and questions are drawn automatically.
- **Tracks:** ENEM, vestibulares, concursos, ensino médio, ensino fundamental, and vestibulinhos (ETEC, COTUCA, COTIL, IFSP, Pedro II, Colégio Militar, FAETEC, EPCAR, and similar institutes).
- **Praticar:** Questões do dia, Fixação, Revisar conteúdos, Desafie-se, and Simulado, with official questions first, clearly marked unofficial bank next, and AI as a capped last resort with plausible distractors. Answers are never shown before an attempt.
- **Question bank:** roughly 35k gated questions reachable (official multiple choice, official true/false, marked unofficial sources), cross-source deduplication, extraction from official vestibulinho exams/answer keys checking the bank before extracting, and an automatic offline pack (target 600 official questions, Wi-Fi aware).
- **Learning loops:** worked-example ladder, distractor feedback with repair retry, spaced wrong-question returns, error notebook, mastery, calibration, flashcards with FSRS and a real card-stack animation.
- **Interface:** 4 floating-island tabs (Início, Estudar, Praticar, Progresso), one gradient hero per screen, question reading typography, 8 authentic themes (including real Liquid Glass blur and Material 3), refresh-rate-adaptive animations (60–144 Hz), accessibility and large-font support.
- **AI as invisible infrastructure:** free, keyless by default; the student never writes a prompt. BYOK is optional and advanced only. YouTube lesson search works keyless.
- **Essays, planning, performance:** ENEM essay correction C1–C5, agenda/Pomodoro, consistency (5 of 7 days), honest near milestones, implementation-intention plans.

## Status

Stages 0–10, Refinements 1–2, UI/UX refinement, Primeira vitória onboarding, learning loops, and milestone APK 0.1 (version 1.1.0) are implemented. Development continues on Expo Go until the next version's MVP. Stage 12 (Windows, Tauri) is not started. Detailed history lives in [docs/](docs/README.en.md).

## Run

Requirements: Node.js ^22.13.0 || ^24.3.0 (Expo SDK 58), pnpm 9.15.4.

```bash
node tools/generate-assets.mjs   # restore icon/splash PNGs (byte-exact, SHA-256 verified)
pnpm install
pnpm run typecheck && pnpm run lint && pnpm run test
pnpm dev   # Expo dev server; open in Expo Go on Android
```

Monorepo layout: `apps/mobile` (Expo/React Native, Android), `packages/core` (domain, Zod schemas, UUIDv7, ports), `packages/db` (SQLite schema/migrations/repositories), `packages/profile` (.studyprofile format), `packages/i18n` (pt-BR default, en-US), `packages/theme` (design tokens), `packages/ai` (keyless AI chain + optional BYOK), `packages/discovery` (keyless YouTube lesson search, official/unofficial question banks, vestibulinho extraction). Build paths (EAS + local Gradle): [docs/BUILD.md](docs/BUILD.md).

## Documentation

Start with the [documentation index](docs/README.en.md). Key documents: [PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md), [ROADMAP.md](docs/ROADMAP.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [DATABASE.md](docs/DATABASE.md), [STUDYPROFILE_FORMAT.md](docs/STUDYPROFILE_FORMAT.md), [I18N.md](docs/I18N.md), [THEMING.md](docs/THEMING.md), [AI.md](docs/AI.md), [SECURITY.md](docs/SECURITY.md), [QUALITY.md](docs/QUALITY.md), [QUESTION-HOSTING.md](docs/QUESTION-HOSTING.md).

Technical documentation and code remain in English; the app interface defaults to Brazilian Portuguese with English support, and this repository's front door is Portuguese first.

## Working rules

- Implement in explicitly authorized stages only; never implement a future stage early.
- No Git commits, pushes, publishing, or remote repository operations without explicit permission.
- The signing keystore/password never enters this repository.
- Real functionality, not demo screens; offline whenever applicable; tests for important functionality.
