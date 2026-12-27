<p align="center">
  <img src="assets/repo-banner.en.png" alt="goStudy — Study without assembling anything. The app builds your day." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.3.1-FF2D96?style=flat-square&labelColor=150F1F" alt="version 0.3.1">
  <img src="https://img.shields.io/badge/Android-APK-59DB8F?style=flat-square&labelColor=150F1F" alt="Android APK">
  <img src="https://img.shields.io/badge/data-on%20device-7DD3FC?style=flat-square&labelColor=150F1F" alt="data on device">
  <img src="https://img.shields.io/badge/account-none-C4B5FD?style=flat-square&labelColor=150F1F" alt="no account">
</p>

<p align="center">
  <a href="https://github.com/ImGxbs/goStudy/releases/download/v0.3.1/gostudy-0.3.1.apk"><img src="https://img.shields.io/badge/Download%20the%20APK-0.3.1-FFFFFF?style=for-the-badge&labelColor=913CFF" alt="Download the APK 0.3.1"></a>
  &nbsp;·&nbsp; <a href="https://github.com/ImGxbs/goStudy/releases">all releases</a>
</p>

<p align="center"><a href="README.md">Português</a> | <strong>English</strong></p>

Personal, offline-first, local-first study platform. Android first (installable APK), Windows later. No mandatory backend, account, cloud sync, API-key pasting, or app-store distribution planned: this repository stores Gabriel's personal version. Study data lives on the device (SQLite) and moves between devices only through `.studyprofile` files the user transfers manually.

> The GitHub interface has no native repository language selector, so this repository uses the standard convention: `README.md` is Brazilian Portuguese (primary) and this file, `README.en.md`, is the full English version. Use the links at the top of each file to switch.

## Start here

|  |  |
|---|---|
| 🟣 **Your day, assembled** | Lesson + flashcards + daily questions in one queue the app builds for you. One tap starts it; nothing to mark, review, or confirm. |
| 🔴 **Real past exams** | 335 complete booklets from 8 exam boards (ETEC, ENEM, FUVEST, COTUCA, UNICAMP, COTIL, EsPCEx, and UPE), faithful to the official booklet — original order, official time, answer key only at the end. |
| 🟠 **Practice without choosing** | Daily questions, Fixação, Revisar conteúdos, Desafie-se, and Simulado drawn from what you are learning. Official questions first; answers never before an attempt. |

## What it does

- **Zero-marking study:** one goal/track choice seeds ready-made subjects, modules, precomputed lesson lines, questions, and flashcards. Tap a subject and its lessons are offered; tap Praticar and questions are drawn automatically.
- **Tracks:** ENEM, vestibulares, concursos, ensino médio, ensino fundamental, and vestibulinhos (ETEC, COTUCA, COTIL, IFSP, Pedro II, Colégio Militar, FAETEC, EPCAR, and similar institutes).
- **Praticar:** Questões do dia, Fixação, Revisar conteúdos, Desafie-se, and Simulado, with official questions first, clearly marked unofficial bank next, and AI as a capped last resort with plausible distractors. Answers are never shown before an attempt.
- **Past exams:** 335 complete booklets from 8 boards rebuilt from the official booklets and answer keys (27,627 questions in the bank, figures downloaded on demand with a permanent cache), with timer, question map, pause, and exact resume. Partial is never dressed up as complete; annulled questions get no invented key.
- **Progress that asks for action:** the most urgent weak spot becomes a 5-question drill in one tap, a guilt-free week, level/XP, and achievements — and the full performance view organized by question, no endless scrolling.
- **Learning loops:** worked-example ladder, distractor feedback with repair retry, spaced wrong-question returns, error notebook, mastery, calibration, flashcards with FSRS and a real card-stack animation.
- **Interface:** 4 floating-island tabs (Início, Estudar, Praticar, Progresso), one gradient hero per screen, question reading typography, authentic themes (Liquid Glass by Apple's criterion, with native refraction on sheets and floating buttons; Material 3 Expressive by Google's criterion, following system colors), refresh-rate-adaptive animations (60–144 Hz), accessibility and large-font support.
- **AI as invisible infrastructure:** free, keyless by default; the student never writes a prompt. BYOK is optional and advanced only. YouTube lesson search works keyless.
- **Essays, planning, performance:** ENEM essay correction C1–C5, agenda/Pomodoro, consistency (5 of 7 days), honest near milestones, implementation-intention plans.

## Status

Version **0.3.1** published as a pre-release (APK `gostudy-0.3.1.apk`, Android, versionName 1.3.1): real past exams, Material 3 Expressive, Liquid Glass sheets, and the redesigned Início/Estudar/Praticar/Progresso tabs. Stages 0–10 and refinements implemented and approved on device; development continues on Expo Go between milestones, with an APK only at an approved milestone. Stage 12 (Windows, Tauri) is not started. Detailed history lives in [docs/](docs/README.en.md).

## Run

Requirements: Node.js ^22.13.0 || ^24.3.0 (Expo SDK 58), pnpm 9.15.4.

```bash
node tools/generate-assets.mjs   # restore icon/splash PNGs (byte-exact, SHA-256 verified)
pnpm install
pnpm run typecheck && pnpm run lint && pnpm run test
pnpm dev   # Expo dev server; open in Expo Go on Android
```

Monorepo layout: `apps/mobile` (Expo/React Native, Android), `packages/core` (domain, Zod schemas, UUIDv7, ports), `packages/db` (SQLite schema/migrations/repositories), `packages/profile` (.studyprofile format), `packages/i18n` (pt-BR default, en-US), `packages/theme` (design tokens), `packages/ai` (keyless AI chain + optional BYOK), `packages/discovery` (keyless YouTube lesson search, official/unofficial question banks, vestibulinho extraction). Build paths (EAS + local Gradle): [docs/BUILD.md](docs/BUILD.md).

This README's banner (and the repository social preview) is generated by `python3 tools/generate-repo-banner.py` from the [DESIGN.md](DESIGN.md) tokens; the pill numbers are real and must be updated at each milestone.

## Documentation

Start with the [documentation index](docs/README.en.md). Key documents: [PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md), [ROADMAP.md](docs/ROADMAP.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [DATABASE.md](docs/DATABASE.md), [STUDYPROFILE_FORMAT.md](docs/STUDYPROFILE_FORMAT.md), [I18N.md](docs/I18N.md), [THEMING.md](docs/THEMING.md), [AI.md](docs/AI.md), [SECURITY.md](docs/SECURITY.md), [QUALITY.md](docs/QUALITY.md), [QUESTION-HOSTING.md](docs/QUESTION-HOSTING.md), [PAST-EXAMS-0.3.1.md](docs/PAST-EXAMS-0.3.1.md).

Technical documentation and code remain in English; the app interface defaults to Brazilian Portuguese with English support, and this repository's front door is Portuguese first.

## Working rules

- Implement in explicitly authorized stages only; never implement a future stage early.
- No Git commits, pushes, publishing, or remote repository operations without explicit permission.
- The signing keystore/password never enters this repository.
- Real functionality, not demo screens; offline whenever applicable; tests for important functionality.
