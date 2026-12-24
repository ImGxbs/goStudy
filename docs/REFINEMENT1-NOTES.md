# Refinement 1 — guided learning loop + AI study tools

Implemented 2026-12-22 after Gabriel authorized Refinement 1.
Scope: [REFINEMENT-SCOPE.md](REFINEMENT-SCOPE.md) R1.1–R1.11.
Items 1–7 (guided learning loop) shipped first; items 8–11 (AI
study tools) are documented in the second half of this file.
Refinement 2, parked items and themes were **not** implemented.
The approved decluttered 4-tab structure
(Início / Estudar / Praticar / Progresso) is preserved; no new tab
and no Home shortcut grid.

## What shipped, item by item

1. **Estudar agora (R1.1)** — one-tap card on Home and in Estudar
   (`section=now`). The app composes today's session from local
   data only (offline-safe): due flashcards → exact next lesson →
   short practice from that module/subject → due wrong returns.
   Counts adapt to the lesson length for an honest ~25–40 min
   estimate. Blocks are skippable and resumable; finishing records
   a study session (streak/XP inputs) once. An empty profile is
   guided to the goal picker, never a dead end.
2. **Continuar de onde parei (R1.2)** — a device-local resume
   pointer (`schema_meta`, per profile, never exported) written by
   lesson opening, Praticar sessions (incl. timed Desafie-se /
   Simulado exam id + original start, so the deadline survives),
   flashcard review, guided session, single-question solving,
   placement and error-notebook re-practice. It stores ids, index,
   the student's own drafts and attempt ids — never gabaritos.
   Home shows the exact activity; stale pointers self-heal against
   live ids on load (deleted targets clear instead of resurrecting).
3. **Wrong questions return spaced (R1.3)** — derived from attempt
   history, no schema change: wrong → return next day; each further
   scheduled attempt spaces to 3 days, then 7 days; two correct in
   a row retire the question; a later wrong reactivates it. Feeds
   Revisar conteúdos (due returns only, capped at 6 per session)
   and Estudar agora (capped at 3).
4. **Automatic error notebook (R1.4)** — Praticar → Ferramentas →
   Caderno de erros. Every still-active wrong question grouped by
   subject/module/topic with correct answer + explanation
   (post-answer context), last-miss and next-return dates, and
   one-tap re-practice of the group. Mastered questions leave
   automatically. Official questions without explanations show the
   gabarito only; nothing is fabricated (AI explanation is R1.10,
   not in this delivery).
5. **Module mastery + placement (R1.5)** — inside a subject
   (tap subject in Estudar): mastery chip + score per module with
   explainable thresholds (mastered = 80% lessons + 5 graded at
   ≥80%, or 10 graded over ≥8 distinct questions at ≥85%), a
   suggested next module, and per-module override
   (mastered/learning/automatic). Mastery **suggests, never
   gates** — every module stays openable. Optional placement test:
   12 questions (10–15 bounds) drawn round-robin across modules
   from the bank only (local → expanded official bank → ENEM API;
   never AI), no gabarito until the end, suggested starting module,
   proven prefix marked mastered, start adjustable by tapping any
   module, undo available. Below 10 bank questions it says so
   honestly instead of starting a fake test.
6. **Goal + cutoff score (R1.6)** — Progresso → Mais → Meta e nota
   de corte (also a Home card). The user sets target, exam, cutoff,
   maximum and exam date — the only manual inputs. Estimate blends
   finished simulados (≥10 questions, size+recency weighted, 70%)
   with recent practice accuracy (30% when ≥20 graded in 90 days),
   shown as a range with labeled confidence, gap to the cutoff and
   countdown. No evidence → no estimate, honestly. Completing a
   simulado updates it on next load (derived, not stored).
7. **Reverse schedule (R1.7)** — from the goal's exam date,
   not-yet-mastered modules are distributed backwards over
   weekdays (subjects interleaved, module order preserved, final
   days reserved for review when there is room) and materialized
   as normal agenda tasks (19:00 local, earlier when a day is
   packed) plus one weekly goal — all editable in Agenda/Metas.
   >80 min/day warns "tight", >120 min/day warns "unrealistic"
   instead of silently producing an impossible plan. Pending
   generated blocks in the past trigger a no-guilt replan
   suggestion; replanning replaces pending generated work and
   keeps done history.

## Persistence (no schema / format-version change)

- **Derived** from existing records: wrong-return state, error
  notebook, mastery, score estimate, reverse-plan preview. They
  recompute identically after a `.studyprofile` import.
- **Portable preferences** (additive keys, exported in
  `.studyprofile`; older files lack them, older apps ignore them):
  `studyGoal`, `moduleMasteryOverrides`, `placementResults`,
  `reverseSchedule` (generated task/goal ids for replan).
- **Device-local `schema_meta`** (never exported):
  `guided_session_<profileId>`, `resume_state_<profileId>`.
- Reverse-schedule tasks/goals and the guided completion session
  are normal Task/Goal/StudySession entities.
- Attempts/reviews/lesson completion recorded during guided,
  placement and notebook flows use the existing machinery.

## Code map

- Pure logic + tests: `apps/mobile/src/refinement/refinement-logic.ts`
  (+ `.test.ts`, one describe per item).
- Service: `apps/mobile/src/refinement/refinement-service.ts`;
  device-local store: `resume-store.ts`.
- UI: `apps/mobile/src/components/refinement/` (guided session,
  runners, error notebook, mastery/placement, exam goal, Home
  cards), wired into Home, Estudar (`section=now`), Praticar
  (`section=errors|resume`), Progresso (`section=exam-goal`) and
  the subject screen.
- Revisar draw cap: `practice-logic.ts` (`wrongCap`, default 6);
  due-only wrong set in `practice-service.ts`.
- i18n: `refinement` namespace, pt-BR/en-US parity (tested).

## Honest limits

- Guided practice/wrong blocks draw from the local bank only (by
  design, offline-first); a brand-new profile may get a
  lesson/flashcard-only session until questions are filled by the
  existing background assembly.
- Placement module attribution for freshly fetched bank questions
  is by module-name tokens in the prompt; questions that match no
  module still count toward the total but prove no module.
- Score estimation from mixed bancas is rough; the range and
  confidence label are the honest surface, not a prediction.
- Reverse schedule assumes weekday study and 40 min/module; the
  generated tasks/goals are editable, but there is no recurrence
  engine (R2.16) and no per-user study-days setting yet.
- Resume is device-local by design (no cross-device sync);
  finishing a session clears it, quitting keeps it.
- Not device-verified yet: Expo Go checklist below.

## Device checklist (Galaxy S24+, Expo Go)

1. Home shows Estudar agora + Meta cards; one tap starts a session
   with blocks in order; skip a block; pause, kill the app,
   reopen — Continuar returns to the exact block/question/card.
2. Miss a question in Praticar; it appears in Ferramentas →
   Caderno de erros grouped with gabarito; refazer o grupo works;
   it is not in Revisar the same day (returns tomorrow).
3. Open a subject in Estudar: mastery chips per module, override
   one module, run the placement test (no gabarito during),
   adjust the suggested start, undo.
4. Progresso → Mais → Meta e nota de corte: set target/cutoff/date;
   Home card shows countdown; generate the plan and check Agenda
   blocks + weekly goal; edit one generated task in Agenda.
5. Start a Simulado, answer two questions, kill the app, reopen
   via Continuar de onde parei — same questions, answers and timer.
6. Airplane mode: Estudar agora still composes from local data.

---

# Refinement 1 items 8–11 — AI study tools

Implemented 2026-12-22. All four tools run on the existing provider
port: **keyless Pollinations by default** (no key pasting in the
core flow), Gemini/OpenRouter BYOK only when already chosen in
Settings (SecureStore keys, unchanged). AI is a free plus, never a
paywall; every result is labeled AI; rate-limit/offline failures
surface as honest typed messages with retry; answers stay hidden
pre-answer (the hint is answer-free by construction, below).

8. **AI lesson summary (R1.8)** — one-tap "Resumir com IA" on every
   module card (subject screen + Revisão rápida/ModuleHome), on the
   current/continue lesson, and in the expanded lesson row (manage).
   Generated from subject/module/submodule/lesson-title metadata —
   **no transcript**: no legitimate keyless transcript source was
   verified, so nothing is scraped and the UI says the summary is
   based on the topic/module. Key points, formulas in school
   notation (RichText/LaTeX), study tip, and 3–5 flashcards offered
   into the deck on user tap (backs hidden until reveal), plus
   save-as-note. Cached device-locally per lesson/module+locale;
   repeats are free and offline, regenerate is explicit.
9. **AI ENEM essay correction (R1.9)** — Praticar → Ferramentas →
   Correção de redação ENEM. Write/paste + optional theme; one tap
   returns C1–C5 (0–200 each, snapped to INEP levels 0/40/…/200,
   total always the computed sum, never model-supplied),
   strengths, fixes, weakest-paragraph rewrite with rationale, and
   an overall comment — labeled a **formative AI estimate, never
   an official INEP grade**. History persists as entities
   (migration v5, below), re-correct/delete supported, exports in
   `.studyprofile` (compact and full). The essay is saved before
   correction, so a rate-limit failure keeps the draft in history.
   A normal ENEM essay fits one keyless call; very long texts
   (>9k chars keyless, >30k BYOK) are corrected in paragraph
   chunks + one synthesis call with progress — chunking instead of
   a paywall; BYOK is only ever suggested, never required. The
   text leaves the device only inside the correction request.
10. **AI tutor + "explain like I'm 12" (R1.10)** — post-answer
    buttons in Praticar modes (immediate feedback), guided/error
    runners, single-question solve, result review, and the error
    notebook: why the chosen option fails / why the correct one
    works in plain language, referencing the student's actual
    choice; simple mode is visibly simpler (short sentences,
    analogy, no unexplained jargon). Optional pre-answer Socratic
    hint (opt-in tap, immediate-feedback surfaces only — never in
    Simulado/placement): the hint request **never contains the
    gabarito** (the context type has no answer field), the prompt
    forbids revealing/eliminating options, and a returned hint that
    still quotes the correct answer or announces it is discarded
    by a leak guard and never shown or cached. Explanations/hints
    cache per question (+mode/chosen/locale) locally; repeats open
    offline.
11. **Photo of a question → step-by-step (R1.11)** — Praticar →
    Ferramentas → Foto de questão. Camera/gallery via
    `expo-image-picker` ~58.0.10 (bundled in Expo Go SDK 58;
    permission strings in app.json). **Keyless vision verdict:
    not feasible today** (live verification below) — the anonymous
    Classic model is text-only (`vision: false`). So the keyless
    flow is: photograph/pick (preview + privacy copy), type/paste
    the question, AI solves step by step in school notation. With
    an optional BYOK Gemini/OpenRouter provider selected, the image
    itself is sent for reading (Gemini `inlineData`, OpenRouter
    `image_url`; model-dependent, errors surface honestly).
    Extracted text, steps, final answer, subject/topic guess;
    offers save-to-bank (real multiple choice only with trustworthy
    options+index, otherwise essay-type with the solution as
    gabarito — missing it in practice lands it in the error
    notebook) and save-photo+solution-to-notes. **The image is
    stored only on that save tap** (copied to app documents);
    otherwise it is never copied or kept, and base64 is only built
    when a vision provider will read it. Failure states keep the
    manual path available with retry.

## Live keyless verification (2026-12-22, from the build VM)

Real requests to Pollinations Classic, spaced for the ~45s/IP
limit. Findings, in order:

- `GET https://text.pollinations.ai/models` → 200, exactly one
  anonymous model: `openai-fast` ("GPT-6 Luna"), aliases
  `openai`/`gpt-oss`/`gpt-oss-20b`/`ovh-reasoning`,
  `input_modalities: ["text"]`, **`vision: false`**.
- The previous default `nemotron-3.5-lightning` → **404** (gone
  from Classic). Every `openai-fast` alias, POST `/openai` and GET
  prompt forms, text and image-part probes → **400** "Invalid model
  or alias: openai/gpt-6-luna:classic" — a server-side alias
  mapping bug that day. `gen.pollinations.ai` requires an API key
  (401 anonymous), so it is not a keyless route.
- Rate limiting is real and shared per network: 402 with
  retry-after was observed between probes (the VM egress IP is
  shared), exactly the honest-error path the UI already handles.

Consequences shipped: the keyless default model now tracks the
catalog (`openai-fast`), and a 400/404 model error triggers **one**
catalog lookup + retry with the catalog's current model name when
it differs, so the next rename self-heals without an app update
(rate limits are never retried). Until Pollinations fixes the
alias, keyless generation itself answers an honest "provider
unavailable" in-app; BYOK paths are unaffected. Summary/tutor/
essay live generation could therefore **not** be verified end to
end that day — prompt building, validation, chunking, caching and
error mapping are unit-tested with mocked providers, and the
device checklist below covers the live retry.

## Persistence (additive migration v5 + format collection)

- **Essays**: new `essay_submission` table (migration v5, additive;
  v4 data untouched, tested from a v4 fixture), core
  `EssaySubmission`/`EssayCorrection` schemas (INEP levels, total =
  sum enforced), `essays.json` collection in `.studyprofile`
  format v1 (additive, optional on read — legacy files without it
  import with `essays: []`, tested; compact and full both carry
  essays because the text is the student's own). Merge/replace/
  tombstone behavior matches other entities (tested).
- **AI cache**: summaries/tutor/hints in device-local `schema_meta`
  (`ai_cache_<profileId>`, capped at 200 entries, oldest pruned,
  never exported — regenerable). Offline repeats verified by logic
  tests; device check below.
- **Photo**: no storage by default; saved notes reference the
  copied image file (device-local path — the note text exports,
  the image file does not travel in `.studyprofile`).
- No other schema/format change; 4 tabs, base UI/animations and
  i18n parity (`aiTools` namespace, pt-BR/en-US) preserved.

## Code map (items 8–11)

- `packages/ai`: new kinds `summary`/`essay_correction`/`tutor`/
  `hint`/`photo_solution` in the port (hint context has no answer
  field), prompts + JSON schemas, validators (summary, essay
  snap/sum, chunk notes, hint leak guard, photo), `essay.ts`
  chunking plan, provider `vision` capability, Gemini/OpenRouter
  image parts, Pollinations catalog self-heal + prompt fitting.
- `packages/core/src/essay.ts`, `packages/db/src/essays.ts`
  (migration v5, snapshot/import), `packages/profile` essays
  collection + preview.
- App: `src/refinement/ai-tools-logic.ts` (cache, contexts, leak
  guard use, stats) + `ai-tools-service.ts` (selected-provider
  orchestration, essay chunking, photo save paths);
  `src/components/refinement/ai-tools.tsx` (summary/tutor/hint
  panels), `essay-section.tsx`, `photo-section.tsx`; wired into
  Estudar (module/current-lesson/manage lesson), Praticar
  Ferramentas (essay/photo cards), practice modes, runners, solve
  panel, result review and error notebook.
- New dependency: `expo-image-picker` ~58.0.10 only (Expo Go SDK
  58 bundled). Lockfile regenerated in /tmp and copied back (known
  EPERM chown quirk); frozen install linked it before the final
  metadata EPERM.

## Verification (items 8–11)

Typecheck 8/8, lint 8/8 (no-hardcoded-strings green), **510 tests
green** (474 + 36 new: prompt building incl. hint answer-freeness,
competency snap/sum/missing-competency, essay chunking, cache
parse/prune/keys, leak guard, catalog self-heal, vision refusal +
BYOK image parts, migration v5 from v4, essay export/import/
legacy-file compatibility, i18n parity). `expo export --platform
android` succeeded (6.2 MB Hermes bundle). Live keyless results
above; not device-verified yet.

## Honest limits (items 8–11)

- Keyless generation was down server-side on verification day
  (alias bug); the app degrades honestly and self-heals on model
  rename, but summary/tutor/essay quality on the keyless model is
  unproven until it answers again. BYOK quality is model-dependent.
- Summary has no transcript input (none legitimately keyless was
  verified); quality is bounded by topic metadata, stated in-app.
- Essay scores are formative estimates with model variance; chunked
  correction of very long essays costs several rate-limited calls.
- Photo reading keyless is transcription-based until a keyless
  vision model exists; BYOK vision depends on the chosen model.
  Saved photo files do not travel in `.studyprofile` exports.
- Hint leak guard is heuristic (quote/announcing detection); the
  primary defense is that the answer is never sent.

## Device checklist (items 8–11, Galaxy S24+, Expo Go)

1. Estudar → subject → module card: "Resumir com IA" generates (or
   shows the honest provider error while Classic is down); repeat
   opens from cache instantly; airplane mode still opens the
   cached summary; flashcards add to the deck, backs hidden until
   reveal; formulas render as school notation.
2. Praticar → Ferramentas → Correção de redação: paste a redação,
   correct; C1–C5 sum to the total; history lists it after app
   restart; export/import profile keeps essays; estimate label
   visible.
3. Answer a question wrong in Praticar: "Explicar meu erro"
   references your option; "Explicar como se eu tivesse 12 anos"
   is visibly simpler; repeat offline from cache. Before answering,
   "Pedir uma dica" gives a Socratic hint with no gabarito.
4. Caderno de erros: tutor buttons work on a grouped wrong
   question.
5. Praticar → Ferramentas → Foto de questão: camera and gallery
   pickers open in Expo Go; keyless copy explains transcription;
   type a question, solve step by step; save to bank and find it
   in Banco de questões; save photo+solution to notes only after
   tapping save.
6. With a Gemini/OpenRouter key selected in Settings: photo is
   read automatically; without a key, nothing asks you to paste
   one in these flows.
