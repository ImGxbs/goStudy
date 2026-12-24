# Quality

Confirmed principles: real functionality, not demo screens; offline whenever applicable; correct persistence; interface/business-rule separation; organized sustainable code; tests for important functionality; proper error handling; data security/integrity; future-version compatibility; up-to-date documentation; no unnecessary dependencies; preservation of defined scope.

## Definition of done (every stage)

A stage is done only when all of these hold:

1. Every item in the stage scope ([ROADMAP.md](ROADMAP.md)) works end-to-end on a real Android device (Galaxy S24+), not only in an emulator or mock.
2. Data created in the stage persists across app restarts and survives the stage's own migration path.
3. Offline behavior verified in airplane mode for everything the planning marks offline.
4. Automated tests for the stage's important logic pass (see strategy below).
5. UI strings exist in pt-BR and en-US (key parity), no hardcoded strings.
6. New entities are included in `.studyprofile` export/import with tests (from Stage 2 onward).
7. Documentation updated: stage notes, decisions made, known limitations.
8. No future-stage functionality was implemented early; no scope was silently dropped.
9. User explicitly approves moving to the next stage. Git operations only with explicit permission.

## Testing strategy — Proposed tooling (D15)

| Level | What | Where |
|---|---|---|
| Unit | Domain rules, spaced repetition, scoring, merge/dedup, format parse/validate, i18n formatting | `packages/core`, `packages/profile`, `packages/ai` (mocked providers) |
| Integration | Repositories against real SQLite (in-memory/file), migrations from fixture DBs of every prior schema, import merge/replace transactions, FTS search | `packages/db`, `packages/profile` |
| Component | Screens/components with React Native Testing Library; theme token completeness; contrast pairs; font-scale rendering | `apps/mobile` |
| Device/manual | Full stage flows on Galaxy S24+, airplane mode, large font, dark theme, file export/import via real share/picker intents | Stage gate checklist |
| E2E (Stage 9+) | Maestro or Detox critical flows, evaluated then | `apps/mobile` |

Specific mandatory test areas:

- **Import/export:** round-trip (export → wipe → import → identical data), merge idempotence (importing twice changes nothing), tombstone propagation, corrupted file rejection, wrong-password rejection, older format version import, preview counts accuracy.
- **Migrations:** upgrade fixture databases from each shipped schema version; failed migration leaves original DB intact.
- **AI validation:** malformed/partial provider responses rejected item-by-item; nothing saves without preview confirmation; no key in logs/exports.
- **Offline:** core flows with network disabled; AI/video actions degrade with clear localized messages.

## Per-stage quality gates

| Stage | Gate highlights |
|---|---|
| 0 | Docs complete; decisions approved/deferred explicitly; no code |
| 1 | App builds and runs on device; navigation shell; i18n + theme tokens working; typecheck/lint/test pipeline green |
| 2 | SQLite + migrations tested; profile export/import round-trip on device; merge/replace proven; encryption benchmarked if adopted |
| 3 | Navigable structure; settings persist; language/theme switching without restart |
| 4 | Content CRUD + global search offline; video manual links work without any API key |
| 5 | Full study cycle: questions → attempts → exams → flashcards/reviews; scheduling tested |
| 6 | BYOK generation with validation + preview; error/quota handling; app complete without AI |
| 7 | Planning/timer correct across backgrounding; notifications best-effort verified on device |
| 8 | Statistics recompute correctly from history after import; gamification derived, not stored counters |
| 9 | Release APK installed and validated on Galaxy S24+; performance/accessibility pass; signing/backup documented |
| 10 | Every theme passes token/contrast/structure checks; hierarchy identical across themes |
| 11 | Local AI capability-gated; no regression to online AI or offline core |
| 12 | Windows build; `.studyprofile` Android↔Windows round-trip; shared packages unmodified in domain |

## Accessibility checks

- Contrast token pairs AA (automated).
- Font scale: largest OS setting + in-app adjustment, no clipped critical text.
- Touch targets ≥ 48dp; localized accessibility labels/roles.
- Color never the only signal.

## Performance guardrails — Proposed

- Cold start and list scrolling measured on Galaxy S24+ at Stage 9; long lists virtualized.
- Database queries indexed per [DATABASE.md](DATABASE.md); no N+1 in list screens.
- Import of a large full backup (synthetic fixture, e.g. 10k attempts) completes without UI freeze (progress indication).

## Documentation quality

- Docs in English; decisions recorded in [DECISIONS.md](DECISIONS.md) when made (status, date, rationale).
- Stage completion notes appended to [ROADMAP.md](ROADMAP.md) status, including known limitations carried forward.
