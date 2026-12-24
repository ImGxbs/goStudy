# Product Plan — Summary

> This is a faithful summary of the user's initial planning ("Plataforma de Estudos — Planejamento Geral", received 2026-12-21). It is **not** a verbatim copy. Where this summary and the original planning disagree, the original planning wins.

## Vision

A complete study platform focused on organization, learning, productivity, and performance tracking: organize content, watch lessons, solve exercises, take mock exams, create flashcards, plan studies, and follow learning progress.

Approach: offline-first and local-first, prioritizing autonomy, privacy, performance, and independence from external servers.

Main goals:

- Android installable app (APK) first; Windows version later.
- Core features work without internet; data stored locally on the device.
- Data transfer between devices through profile files.
- AI-generated exercises available from the first version.
- Architecture prepared for future local AI.
- Modern, customizable, accessible interface.

## Fundamental principles

### Offline-first

These must work offline: organizing subjects/content; consulting registered lessons/materials; solving locally available exercises; flashcards and reviews; notes; planning and agenda; study session records; statistics; profile/data management.

Internet is needed only for external features: discovering new video lessons and using online AI providers.

### Local storage

SQLite is the primary data source. No remote database, no mandatory account, no mandatory own server. Data stays on the user's device. Database migrations allow safe structural evolution.

### Portability

The full study environment transfers between Android and Windows via `.studyprofile` files, preserving: subjects/content, exercises/questions, answers and previous attempts, mock exam results, flashcards and review history, notes, planning/activities, statistics and study history, preferences/settings.

### Independence from external services

Core operation must not depend on proprietary services, subscriptions, or third-party servers. External services are used only when necessary and should have manual or local alternatives whenever viable.

## Platforms and technologies

### Android (first)

React Native, Expo, TypeScript, Expo SQLite, Expo SecureStore (credentials), Zod (data validation), Expo EAS Build (APK generation). Optimized for modern Android devices: fluidity, memory, responsiveness, offline operation.

### Windows (future expansion)

Tauri 2, React, TypeScript, SQLite. Reuses business logic, data models, validation schemas, and shared services from Android. Interface may adapt to desktop while preserving visual identity and overall experience.

### Technical organization

Separation between: applications/interfaces, business rules, database, models/validations, profile/export system, AI integrations, themes and internationalization. Definitive structure chosen for maintainability and Android/Windows code sharing.

## Features

### Dashboard

Access center: continue studying, pending activities, flashcard reviews, today's agenda, study goals, time studied, recent performance, subjects in progress, next-content recommendations, quick access. Clear, without information overload.

### Study organization

Subjects; topics/subtopics; lessons and materials; video lesson playlists; favorites/bookmarks; personal notes; tags/categories; global search; studied-content tracking. Flexible depth, no excessively rigid structure.

### Video lessons

An organizer, not a hosting platform: search lessons online; manual link registration; organization by subject/topic; playlists; local metadata (title, description, duration, thumbnail); open video on the original platform; favorites and access history. Official APIs and permitted access methods only; YouTube integration must consider the YouTube Data API, its limits and quotas.

### Exercise bank

Question types: multiple choice, true/false, essay (dissertative), column matching, fill-in-the-blank. Solving, automatic correction when possible, answer key and explanations, attempt history, repetition, filters by subject/topic/difficulty, highest-error identification, custom lists, categorization.

### Mock exams

Custom exams: subject/content selection, configurable question count, difficulty, time limit, automatic correction, final result, exam history, performance analysis, attempt comparison, reinforcement identification.

### Flashcards and spaced repetition

Manual and AI-assisted creation; organization by subject/topic; correct/incorrect records; review history; difficult-card identification; review scheduling; memorization statistics. Spaced repetition prioritizes what needs review.

### Planning and productivity

Agenda, calendar, daily/weekly/monthly goals, task list, planning by subject, study session records, study timer, Pomodoro, studied-time history, reminders/notifications.

### Statistics and performance

Total and per-subject study time; exercises solved; accuracy rate; grade evolution; performance by topic; daily/weekly/monthly history; hardest content; pending reviews; study consistency; study streaks. Used for useful information and study recommendations.

### Gamification

Study streaks, achievements, completed goals, activity points, consistency indicators, visual rewards. Encourages regularity without excessive competitiveness.

## Artificial intelligence

Important, never a mandatory dependency.

### Online AI (first version)

Exercise generation via external providers: free providers when available; BYOK (user's own key); provider-independent architecture (add/replace providers); validation of generated answers; preview and edit before saving; generation by subject/topic/difficulty; explanations and answer keys; AI-assisted flashcards.

Gemini API and OpenRouter are candidates to evaluate (availability, models, free limits, current terms). **No shared key embedded in the app.** Credentials stored via OS secure mechanisms (Expo SecureStore).

### Local AI (future)

Locally executed models: offline exercise generation, content explanations, performance analysis, difficulty identification, personalized recommendations, flashcards, study organization help. Same integration interface as online providers.

## Profiles and `.studyprofile` files

- **Compact export:** essential study-environment data (settings, organization, what is needed to continue on another device).
- **Full backup:** everything relevant, including exercise history, previous answers, mock exam results, flashcard history, statistics, study sessions, notes, planning, settings.
- **Import:** integrity check, file version identification, data preview, merge option, replace-current-profile option, duplicate identification/prevention, cross-version compatibility, safe transactional operation.
- **Security:** optional password encryption for full backups, integrity verification, protection against invalid/corrupted files, safe data handling during import/export.
- Format must evolve without breaking compatibility with older files.

## Interface, design, customization

### Fixed hierarchy

Consistent navigation and visual hierarchy. Themes must never change: screen organization, information hierarchy, navigation, functional element position, feature behavior. Themes control appearance only.

### Theme system

Changeable: colors, typography, borders, corner radius, shadows, transparency, visual effects, icons/decorative elements compatible with the fixed structure. Prepared from the start to add themes without rebuilding screens.

### Initial visual identity

Material Design 3 + One UI references: dark interface, good legibility, clear visual hierarchy, intuitive navigation, modern components, consistent spacing, refined appearance, comfortable on mobile screens.

### Future themes

One UI, Liquid Glass, Material Design 3, minimalist, others — all respecting the same functional structure.

### Accessibility

Font size adjustment, adequate contrast, legibility, OS accessibility compatibility, responsive interface.

## Internationalization

Initial languages: Brazilian Portuguese (pt-BR, default) and American English (en-US). Language switchable in settings. No UI text hardcoded in components; separate translation files; code, identifiers, variable names, and technical documentation in English; dates/times/numbers adapted to locale. New languages without structural changes.

## Data security and integrity

Database in private app storage; OS protection mechanisms; secure API key storage; input validation; transactions for important operations; controlled migrations; integrity verification; protection against invalid imports; full backups with optional encryption. No mandatory authentication or remote sync.

## Roadmap (summary)

Stages 0–12, each independent with its own scope and completion criteria. Full detail in [ROADMAP.md](ROADMAP.md).

0. Planning and documentation
1. Technical foundation
2. Database and profiles
3. Structure and navigation
4. Content organization
5. Learning system
6. Online AI
7. Planning and productivity
8. Dashboard and performance intelligence
9. Quality and first Android version
10. Visual evolution and advanced themes
11. Local AI
12. Windows application

## General quality criteria

Real features, not demo screens; offline whenever applicable; correct data persistence; interface/business-rule separation; organized, sustainable code; tests for important features; proper error handling; data security/integrity; future-version compatibility; up-to-date technical documentation; no unnecessary dependencies; preservation of all defined scope.

## Expected final result

Complete installable Android app; Windows app in the same ecosystem; local independent database; profile transfer between devices; complete study organization; video lessons by subject/topic; exercises, mock exams, flashcards; online AI content generation; optional local AI; agenda/goals/productivity; statistics/performance; advanced theme system; multiple languages; offline local features; user control over their own data.

Central principle: a complete, modular, independent, portable study platform where the user controls their content, history, and data, without depending on online infrastructure to study.
