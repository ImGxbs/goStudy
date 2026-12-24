# Next improvement front — proposals (2026-12-23)

**Status: PROPOSAL ONLY.** Gabriel chose "Pesquisa e propõe a próxima
frente" after approving the card-stack animation, again preferring to
improve over generating APK 0.1. Nothing here is implemented or
authorized. Five parallel research passes: competitors, learning
science, Brazilian student reality/accessibility/low-end, internal
residual audit, onboarding/retention.

## Where goStudy stands

Stages 0–10, Refinements 1+2, pre-APK all-areas package,
vestibulinhos, question-bank and flashcard-creation simplification,
visual audit, lesson/module quality audit (138 modules/962 lessons,
0 dead videos of 946), speed/fluidity with 60/90/120/144Hz-adaptive
animation, hooks-crash fix + regression guard, card-stack animation.
1024 tests + 1 skipped.

Consensus: **goStudy is not behind on headline features.** Most of
`IMPROVEMENT-PROPOSALS.md` (2026-12-22) was implemented the same day.
Competitor edges that remain are narrower than they look — error
notebook, TRI estimate, AI tutor with hint ladder, essay theme bank,
own-material ingestion, mastery, audio review, official calendar,
Anki import/export all already exist in some form. The gains now are:
(1) first-session value, (2) closing learning loops, (3) verifying
what was built on a real device and repairing existing profiles,
(4) Brazilian-reality depth, (5) offline/low-end completeness.

Standing principles: automation-first, answers hidden pre-attempt,
keyless AI, no paywall, offline-first, no mandatory account, guilt-free,
4 tabs, license honesty. Effort: S ≤1 session, M 2–3, L 4+.

---

# Ranked fronts

## 1. Primeira vitória — first opening that already teaches ⭐ recommended
**Impact: very high · Effort: M**

Evidence: education-app D1 retention ≈15–25%, D7 ≈6–9%; first-lesson
completion is the strongest early predictor; value must arrive in
<60s to first action, <5min to first completed win; tutorials don't
help (NN/g). goStudy already has ≤3 decisions, zero marking, no
account — the friction half is solved. The value half is not: after
choosing a track the user lands on a rich Home, and the first "win"
may require a long external video.

Concrete scope:
- After track pick, land in a scripted ≤5-min micro-session, not
  Home: 1 short offline concept card + 3 easy questions from the
  seeded module (first near-guaranteed success), ending in a visible
  win screen naming what was started.
- The 3 questions double as an invisible diagnostic (never labeled a
  test) calibrating starting difficulty/module entry point.
- "Não sei ainda — só explorar" escape + "pode trocar depois sem
  perder nada"; each track card shows its first lesson title.
- Win screen ends with tomorrow already decided: endowed progress
  (day 1 of 7 pre-checked), tomorrow's exact lesson, 1-tap
  implementation intention (manhã/noite), and only then the
  notification primer previewing that exact reminder.
- Session-1 Home: one hero CTA, everything else visually secondary
  until first win; every empty state seeded with a 1-tap action
  (Progresso shows today's plan, not 0%).
- First-week arc: D1 flashcard review of D0, D3 milestone, D7 recap.
- Local, privacy-respecting funnel log (track → first action → first
  win → D1/D7 return), export only on tap.

## 2. Fechar os loops de aprendizagem
**Impact: high · Effort: M**

goStudy has retrieval (g=0.37 classroom), spacing (0.20),
interleaving (0.40), pre-test, confidence. Next gains are mechanism
quality, not new techniques:
- **Worked-example → fading ladder** per skill (biggest gap):
  video → official questions is a cliff for novices. Fully worked
  example → completion problem → independent question, faded by
  demonstrated mastery; strong students skip. Worked examples
  g=0.48; expertise reversal d≈+0.51 novice / −0.43 advanced.
- **Distractor-specific elaborated feedback + repair attempt**:
  elaborated feedback 0.49 vs answer-only 0.32 vs right/wrong 0.05;
  timing alone g=0.03. "Você escolheu B — essa é a armadilha porque…"
  plus one hinted retry before reveal. Simulado stays feedback-free
  until the end.
- **Calibration loop**: predict score before simulado → compare →
  app auto-reallocates queue to overconfident-weak areas;
  hypercorrection flag on high-confidence errors; low-confidence
  errors get more spaced returns. Monitoring interventions g=0.25;
  AI calibration RCT +8.9% gains.
- Generate-before-recognizing variants (cover-the-options, cloze),
  successive relearning to criterion for must-keep questions,
  confusable contrast sets (mitose×meiose) blocked→interleaved.

## 3. Verificação real + reparação do perfil existente
**Impact: high (trust) · Effort: S–M**

No known critical code defect blocks building APK 0.1. What blocks
calling it quality-verified:
- **Existing profiles never receive repaired lesson lines** — seeding
  never re-seeds modules with lessons, so Gabriel's installed profile
  keeps pre-audit lines. Needs a progress-preserving repair/migration
  path. This affects Gabriel's own use today.
- Large unverified-on-device surface from 2026-12-22 (pre-APK slices,
  bank redesign, typography, visual audit, lesson quality, fluidity
  comparison video, hooks fix, card-stack feel). Computer tests ≠
  phone proof — already bit 5× (SDK, import, images, Liquid Glass,
  hooks).
- Standalone-only unknowns Expo Go cannot prove: follow-system theme,
  notification delivery/battery optimization, predictive back, blur
  and cold-start on 4GB hardware.
- Cheap release-safety: block `RECORD_AUDIO` permission explicitly
  (plugin default may reintroduce a mic permission with no voice
  feature), bump version/versionCode, signing-key backup in two safe
  places (Gabriel manual action; loss = never update installed app).
- Release paths unproven on device: corrupt-DB recovery, auto-backup
  SAF fallback, profile switch mid-fetch/AI.
- Profile import retest remains deferred by Gabriel — surfaced, not
  pushed; it is the Expo Go → installed-app transfer path.

## 4. Brasil real — prazos, dados, acessibilidade
**Impact: high · Effort: M (curadoria contínua)**

- 87% of classes D/E are mobile-only; 52% of prepaid users ran out of
  data in 3 months; best-selling phones are 4GB RAM/HD+/60Hz.
  Reference device should be Galaxy A06/Moto G05 class, not S24+.
- **Copiloto de prazos** depth: isenção ≠ inscrição, atendimento
  especializado with laudo in the inscription window, cartão/local,
  Sisu 5 days / Prouni 4 days / Fies, lista de espera, matrícula —
  checklist, documents, reminders outside school hours, exam-day
  plan offline, Brasília timezone explicit. Calendar exists; this is
  the bureaucracy layer on top. Each date sourced + "verificado em".
- **Data/storage economy as default**: Wi-Fi-only downloads, MB shown
  before downloading, per-module packs, audio/text alternative to
  video, storage meter + 1-tap cleanup.
- **Accessibility where demand is**: ENEM specialized attendance
  +191% (2022→2025); TDAH+TEA = 58% of it. Focus mode, predictable
  UI, reduced stimulus, configurable extra time in simulado (+60min
  like ENEM), offline TTS of questions (auxílio leitura is the #2
  requested resource), font to 200%, spacing control, captions/
  transcripts before Libras avatar (avoid low-quality avatar).
- Lei 15.100/2025: reminders only outside school hours; micro-sessions
  5–15min with exact resume; plain language + edital glossary
  (16% of youth functionally illiterate, INAF).

## 5. Pacote offline por aula + orçamento low-end
**Impact: high · Effort: M–L**

- Per lesson/module precomputed pack: 1-screen summary + 5 flashcards
  + 3 questions + mind map — study continues when video can't stream
  (franquia acabou). Descomplica/Gran's strongest practical edge.
- Formal low-end budget: APK size, cold start, RAM in simulado,
  compressed question images with zoom on demand; FlatList + SQL
  pagination (currently windowed slices in ScrollView), expo-image.
  Risk concentrated on weak 60Hz/4GB devices, unmeasured.

## 6. Conteúdo — catálogo v3 e buracos honestos
**Impact: medium · Effort: M–L**

- Catalog v3: EM×EF name collisions, questions/flashcards per module
  proportional to width (not uniform 5/6), concursos depth toward
  edital, IF-track vs IFSP format, lit-obras vagueness,
  qui-organica/fis-eletricidade splits; residual lines
  (his-contemporanea, fis-optica order), duplicates 16, 12 lessons
  >90min, language modules thin.
- ETEC own bank ~100 questions; FAETEC/Colégio Militar/IFSP no own
  bank; civil concursos parser yield unproven on real PDFs; lei-seca
  pack only 16 articles; math notation failing cases still need a
  concrete example from Gabriel.

## 7. Redação — ecossistema, não só correção
**Impact: high for ENEM, medium overall · Effort: M**

Annotated nota-1000 models by C1–C5, repertoire bank depth, cycle
correct → rewrite weak excerpt → compare evolution, deterministic
pre-checks before AI. No credits/monthly limits.

---

# Explicitly NOT to do

- Paywall, lives/energy, streak-repair sales, essay/question credits,
  AI as paid tier (Duolingo/Quizlet/Descomplica/Gran models).
- Leagues/rankings/leaderboards, guilt notifications, sad mascot,
  confirmshaming, fake urgency/social proof, nagging permissions.
- Learning-styles matching, rereading/highlighting as study, AI
  summary as the study act, expressive-writing-before-exam,
  sleep-learning audio, dyslexia-font marketing, low-quality Libras
  avatar.
- Scraping competitors' commentary/gabaritos, YouTube downloads,
  unlicensed datasets, storing gov.br credentials or laudo uploads.
- Manual flows: prompt-writing, subject marking, review/confirmation,
  complex filter assembly as core experience. Copy competitors'
  result (ready session), never their homework.
- Community/comments per question now (moderation, online, quality).

# Recommendation

**Front 1 — Primeira vitória** next: it is the only front that
changes whether a new student stays at all, it reuses everything
already built, and it is fully automation-first. Front 3's two cheap
items (RECORD_AUDIO block, version bump) plus signing-key backup
should happen whenever Gabriel approves APK 0.1; the profile-repair
path in Front 3 is the strongest alternative if he prefers fixing
his own installed experience first. Front 2 is the best pure
learning-quality step after that.

Options to present: Primeira vitória (onboarding) · Fechar os loops
de aprendizagem · Verificação e reparação do perfil · Brasil real
(prazos/dados/acessibilidade).
