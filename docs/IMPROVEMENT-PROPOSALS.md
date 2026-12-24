# Improvement proposals before the milestone APK (0.1)

**Status: PROPOSAL ONLY (2026-12-22).** Gabriel chose "Pesquisa e
propõe melhorias" before generating the milestone APK he calls 0.1.
Nothing here is implemented or authorized. Five parallel research
passes: (A) learning science, (B) retention/motivation, (C) content
quality/coverage, (D) product gaps + technical quality, (E) Brazilian
student reality. Approving this document is not authorization to
build; each package starts only with Gabriel's explicit go-ahead.

## Where goStudy stands (grounding)

Stages 0–10, Refinement 1+2, prebuilt lesson lines (125 modules,
866 lessons), expanded official bank (~16.8k questions, 22 bancas),
Praticar 5 modes, ENEM real mock + SISU simulator, FSRS, error
notebook, mastery/placement, goal/cutoff + reverse schedule, guided
daily session, 8 authentic themes, keyless automatic AI chain
(Kilo → OVH → Pollinations), decluttered 4 tabs, back-button and
Liquid Glass crash fixed, ~701 tests. Research consensus: goStudy is
**not behind on headline features**. The gains now are (1) release
safety, (2) learning-mechanism tuning, (3) return-without-guilt,
(4) Brazilian-reality fit, (5) a few content holes.

Standing principles every proposal must obey: automation-first (app
decides, user studies; no prompts, marking, review/confirmation),
answers hidden pre-attempt, keyless AI, no paywall, offline-first,
no mandatory account/cloud, guilt-free, 4-tab declutter preserved,
license honesty.

Effort scale: S ≤1 session, M 2–3, L 4+ / new subsystem.

---

# Recommended pre-APK 0.1 package

What must be in 0.1 is mostly **correctness and data safety**, plus
the cheapest high-impact learning/retention wins. No new tab, no new
subsystem. Estimated ~8–11 sessions total.

## Release-safety must-fixes (D)

| # | Item | Impact | Effort | Why pre-APK |
| --- | --- | --- | --- | --- |
| M1 | Cross-profile write safety (profileId + generation token on every async write; switch drains/cancels queues) | Critical | M | Contamination of another profile's data is trust-ending and unfixable retroactively |
| M2 | Backup transactional snapshot (single read transaction / VACUUM INTO copy, manifest, verify-on-write, keep previous on failure) | Critical | M | A torn auto-backup looks valid and suppresses the stale reminder |
| M3 | DB failure recovery (integrity check, recovery screen: restore backup / export raw DB / fresh profile quarantining corrupt file; migration rollback copy) | Critical | M (min S) | First standalone install is when storage/migration surprises appear; crash loop = total loss |
| M4 | Network total deadlines + cancellation on every fetch path (shared wrapper, abort on exit/switch, partial results kept) | High | M | "App travou" on real Brazilian mobile data; also feeds M1 |
| M8-lite | Versioned cache loaders, lite (generation token discards stale completions; cached snapshot first) | High | S | Kills stale-overwrite correctness half; full redesign post-APK |
| M5 | Follow-system theme verified in standalone APK (`userInterfaceStyle: automatic` + expo-system-ui; only testable in real binary) | High | S | Expo Go masks the bug; shipping unverified = feature silently absent |
| M6 | Muted-text contrast AA matrix across all 8 themes (muted/placeholder/disabled on every real surface incl. glass/gradients) | High | S | Cheap, testable; muted-on-glass is where authenticity pass could regress |
| M7 | Keyboard covering FAB/bottom fields audit (essay, annotation, search, edits; Samsung + Gboard, font 1.3) | High | S–M | Daily-use severity, reads as "broken" |
| M10 | Privacy-respecting local diagnostics (ring-buffer crash log, no SDK/server, export only on user tap) | High | S | Without it, milestone feedback is "travou" with no evidence |
| M9 | Release-build performance budget on 4GB-class hardware + auto low-end mode (disable native blur/heavy animation when device is weak) | High | S measure / M fix | 88% Android, entry phones 4GB RAM (E); Expo Go numbers are meaningless |
| M11 | TalkBack + font-scaling golden-path pass (first opening → Estudar agora → question → flashcards → backup) | High | S–M | Accessibility is a standing Gabriel requirement; 89,770 ENEM specialized-attendance in 2025 (E) |
| M12 | Survey leftovers: generic mock resume slot (needs Gabriel decision), silent-catch audit, device verification of back matrix/blur/fullscreen/predictive back on APK | Medium | S | Known-unknowns closed or explicitly accepted |

## Cheap high-impact wins to include pre-APK

| Item | Source | Impact | Effort |
| --- | --- | --- | --- |
| Dead-video detection + auto-replacement for 866 prebuilt lessons (keyless oEmbed probe, suspect/dead states, silent top-up preserving progress) | C1 | High | S |
| Confidence capture "Chutei / Tenho certeza" + hypercorrection queue (high-confidence errors prioritized, contrastive feedback) | A3 | High | S |
| AI guardrails: attempt → hint ladder → explanation; recall-before-summary (60s recall, then AI shows omissions) | A6 | High | S–M |
| Presence-minimum separated from daily goal + weekly consistency as headline metric | B1 | High | S–M |
| Notification budget policy (max 1/day, none if already studied, anchor hour, decay on non-response, never guilt copy) | B3 | High | S–M |
| Micro-sessions "Tenho 5/10 minutos" (offline, resumable, one-hand, from current module + due cards) | E4 | High | S–M |
| Report-question quality flag (one tap hides item, queues replacement; math-notation golden set from Gabriel's real examples) | C12 | Medium | S |

**Explicitly not pre-APK:** any L item, own-material ingestion,
concursos-civis parser, widget, voice, manipulatives, calendar
content build-out beyond a first ENEM dates set (see quick wins).

---

# Ranked proposals by group

## Quick wins (days, S effort)

1. **Dead-video auto-repair** (C1) — protects "tap subject, watch".
2. **Confidence + hypercorrection** (A3) — metacognition for one tap;
   delayed judgments g=0.93 accuracy; high-confidence errors are the
   most correctable.
3. **AI guardrails** (A6) — Bastani et al. 2025: unguarded GPT-4
   +48% practice, −17% later unaided; guarded tutor mitigated harm.
   AI must never substitute the attempt.
4. **Presence-minimum + weekly consistency** (B1) — Duolingo: one
   lesson keeps streak → day-14 retention +3.3%, 7-day streak users
   +10.5–40%; Khan weekly streak requires mastery, not daily presence.
5. **Notification budget** (B3) — RCT: notifications 82% adherence
   vs 49% control, but collapse when stopped + fatigue; decay, don't
   escalate.
6. **Micro-sessions 5/10 min** (E4) — 16.6% of youth work + study;
   fragmented time is the real budget.
7. **Eve-of-exam pack + Sunday review** (parked P.1/P.2, D) — cheap
   compositions of existing data.
8. **Saved filter presets + capacity-aware plan** ("quantas horas por
   dia?", honest re-scope) (D P-J, E5).
9. **Storage/data-saver controls** (cache sizes, clear per category,
   Wi-Fi-only fills) (D P-Q, E2) — prepaid ~R$30, 12–16GB franchises.
10. **Sleep-aware evening retrieval + next-day retest; no late
    notifications; freeze protects sleep** (A13) — sleep g=0.44
    (0.28 corrected).
11. **One-tap implementation intention** ("Depois do jantar…"
    presets) (A14/B4) — d≈0.15–0.36 corrected, still positive.
12. **Guess detector** (parked P.10) — fast+hard+correct enters
    spaced return as "confirmar domínio".

## Medium (1–2 weeks, M effort)

1. **Return mode after absence** (B2) — no debt wall: accumulated
   progress shown, plan recalculated, overdue reviews redistributed
   with daily cap, first session light. Anki abandonment cycle and
   streak-loss abandonment are the evidence.
2. **Pretest before theory** (A1) — prequestions g=0.54–0.66 for
   asked material; 2–3 unscored "chute sem medo" items per concept,
   variant re-asked after + spaced.
3. **Similar-type interleaving / discrimination sets** (A2) —
   g=0.42 overall, math RCT 61% vs 38% at one month; confusion sets
   from taxonomy + error data; not for first exposure or vocabulary.
4. **Successive-relearning criterion** (A4) — replace "two correct
   retire" with concept-level consolidation across ≥3 spaced
   sessions incl. variant + interleaved occurrence.
5. **Difficulty calibration: INEP TRI priors + local Elo** (C2) —
   real a/b/c parameters where matchable, banca priors elsewhere,
   per-subject θ; modes target distinct success bands; simulado
   estimate becomes difficulty-adjusted, still labeled estimate.
6. **Official calendar + bureaucracy alerts** (E1/E6) — isenção
   (abr), inscrição (mai/jun), Sisu/Prouni/Fies (jan/fev windows of
   4–5 days), Pé-de-Meia, specialized attendance; embedded versioned
   data, source + "confira no edital", local notifications D-30/7/1.
   Highest irreversible-loss prevention; S/M.
7. **Incidence-weighted prioritization** (D P-B) — topic frequency
   computed from the on-device official bank × user weakness drives
   Estudar agora/reverse schedule; labeled as bank frequency.
8. **Prerequisite remediation loop** (D P-C) — repeated submodule
   errors auto-insert prerequisite lesson + easy questions, then
   return; suggestion, never lock-out.
9. **Lei-seca Direito pack** (C3) — official legal texts are excluded
   from copyright (Lei 9.610 art. 8º, IV); deterministic cloze/T-F/
   matching from Planalto articles + grounded AI cases; fills
   Direito Constitucional/Administrativo/Penal/Civil honestly.
10. **Redação theme bank + repertório + essay in simulado** (C4/D P-E)
    — factual theme list linked to INEP cadernos (motivator texts
    link-only), original training themes, C5 checklist, deterministic
    pre-checks before AI correction.
11. **Grouped base-text practice: língua estrangeira + interpretação**
    (C5) — texto-base groups drawn together; ENEM inglês/espanhol is
    5 reading questions/year, generic draw starves/repeats; language
    choice diagnostic.
12. **Commented-question tiers** (C6) — official justificativa where
    it exists / lei-seca-grounded / AI cached, origin always labeled;
    generate on first error, cache forever offline.
13. **Exam-date-aware spacing** (A8) + **adaptive Questões do dia
    difficulty** (A9, target ~70–85% success, keep friendly framing)
    + **delayed-mastery/calibration display** (A11: "visto hoje /
    lembrei depois de dias / consolidado em mistura").
14. **Retrieval interspersed in lesson lines** (A7, g=0.25) and
    **generative completion** (A10: why-is-B-wrong choices, diagram
    labelling, step ordering; structured before free text/voice).
15. **FSRS optimizer + FSRS-6 + leech handling** (D P-D) — fitted
    parameters recall error 4.37% vs SM-2 14.84% (Anki benchmark);
    minimum-sample gate, shrinkage to defaults.
16. **Audio study queue** (D P-F, parked P.6 narrowed) — "Ouvir
    revisão" TTS queue of summaries/errors/flashcards, offline,
    media controls; no YouTube audio extraction.
17. **Weekly closing + replan** (B7) and **load budget** (B6: review
    cap, pause new content when backlog high, rest is planned).
18. **Mastery-progress card** (B5: themes leaving risk zone, official
    accuracy trend with sample minimums) over XP-only feedback.
19. **Atualidades digest** (C7) — Agência Brasil runtime, credited,
    link-first, partner content excluded, non-commercial caution.
20. **BNCC/ENEM-matrix coverage audit** (C8) — habilidade codes +
    short original labels; dev dashboard for silent gaps.
21. **Widget** (parked P.8, D P-K) — unblocked by standalone APK;
    streak + Questões do dia + next lesson, 1 tap to studying.
22. **Voice answering/dictation** (parked P.3, D P-G), **cloze +
    typed-answer cards** (D P-H), **mind maps from summaries**
    (D P-I), **smart notifications** (parked P.9, D P-L, under B3
    budget), **Anki import/export** (D P-O).
23. **Accessibility presets** (E7: leitura fácil, alto contraste,
    ler para mim, tempo extra no simulado) and **school-hours mode**
    (E9: Lei 15.100/2025 — silence reminders, prepare day's pack,
    printable one-page summary).

## Big bets (L effort, post-APK)

1. **Own-material ingestion** (D P-A, parked P.7 expanded) — PDF/
   text/photo of notes → ready module (summary, flashcards,
   questions, answers hidden). Quizlet Magic Notes equivalent; the
   largest remaining manual-work hole. Risks: keyless AI limits on
   long docs, OCR quality, user-files-only copyright stance.
2. **Concursos civis official-PDF index + runtime parser** (C9) —
   metadata index only shipped; runtime download of official
   Cebraspe/FGV/Vunesp PDFs, on-device extraction, quality gates,
   attribution. No clean keyless structured dataset exists; FCC
   candidate-area rejected. Parallel: upstream request to
   `bsvaz/banco-de-questoes`.
3. **Worked-example fading ladders** (A5) — g=0.48 worked examples;
   expertise reversal (help novices d≈0.5, hinder advanced d≈−0.43);
   per-concept entry rung from mastery. Content segmentation is the
   hard part.
4. **Offline content packs** (C10/E2/E11) — own cache + lei seca +
   original summaries; OER (Khan CC BY-NC-SA, OpenStax, MEC RED)
   only with per-item license manifest and non-commercial decision;
   shareable module pack file for school/Bluetooth/microSD.
5. **Interactive manipulatives** (D P-P) — function graph, fraction
   bars, circuits; gated on incidence data, accessible alternatives.
6. **Regionalization** (E10) — UF vestibulares, Brasília-time
   conversion, local reading lists; content cost dominates.
7. **College/technical tracks** (parked P.4) — only with demand.

---

# Explicitly rejected

Violating Gabriel's principles or the evidence:

- **Paywalls, energy/hearts rationing, streak-repair sales, AI as
  paid tier** (Duolingo/Quizlet/Descomplica/Gran/Estratégia/Khanmigo
  models) — goStudy's free keyless plus already beats these.
- **Leaderboards, leagues, rankings, friend quests, social
  pressure, divulging failures** — help top-third, reliably
  disengage bottom; Brazilian exam comparison is already intense.
- **Guilt notifications, sad mascot, loss threats, streak betting**
  — short-term opens, long-term abandonment; conflicts guilt-free.
- **Loot boxes / random XP** — slot-machine mechanics; vary content,
  not reward.
- **Learning-styles matching, rereading/highlighting as study,
  AI summary as the study act, blocked easy practice as mastery,
  decorative dual coding, match-game success advancing mastery,
  unguarded AI answers, exact spacing folklore, 85% rule as law**
  (A, evidence rejects).
- **Scraping Qconcursos/Tec/Estratégia/Gran/Descomplica commentary,
  cursinho gabaritos comentados, YouTube transcript scrapers,
  YouTube video/audio downloads, FCC candidate-area cadernos,
  datasets without license** (C, licensing/ToS rejects).
- **True offline YouTube downloads** (parked P.5) — rejected in
  current form; offline = own cache + licensed/original content.
- **Live classes, mentoria, community libraries, mandatory
  account/cloud sync, local AI** (Gabriel already cancelled local AI
  as too demanding; keyless chain replaces it).
- **Manual deck/card authoring as core flow, prompt-writing,
  subject marking, review/confirmation steps** — automation-first
  is inviolable.

# Evidence highlights

- Learning: classroom meta-analysis 2026 (53 studies, 7,303
  students): retrieval g=0.37, distributed g=0.20, interleaving
  g=0.40 — real but modest; combine with worked examples/feedback/
  transfer, don't oversell quizzes. Pretesting g≈0.54–0.66 (asked
  material only). Unguarded AI harms unaided performance (−17%).
- Retention: minimum-to-keep-habit ≪ ideal goal; return-after-absence
  is the critical moment (Anki review debt, streak-loss abandonment);
  notifications need budget + decay; mastery progress > XP.
- Content: official questions are not public domain (Lei 9.610);
  runtime-fetch + attribution + non-commercial is mitigation, not
  clearance — commercial distribution still needs rights review.
  Lei seca is the safest concursos source. INEP TRI parameters exist
  in microdata.
- Brazil: 87% of classes D/E mobile-only; entry phones 4GB RAM;
  prepaid data finite; 42% of out-of-school youth left to work;
  ENEM specialized attendance +191% (2022→2025); anxiety
  symptomatology ~41% in a pré-vestibular sample; Lei 15.100/2025
  restricts phones in school. Calendar windows (isenção, Sisu,
  Prouni, Fies) are short and irreversible if missed.
- Product: competitors' remaining edges are own-material ingestion
  (Quizlet), incidence prioritization (Estratégia), prerequisite
  routing (Khan), essay theme/repertoire banks (Descomplica),
  FSRS fitting (Anki) — all adoptable without paywall/account.

# Decisions needed from Gabriel

1. Approve the pre-APK 0.1 package as scoped (safety must-fixes +
   cheap wins), or trim/expand it?
2. Generic mock-exam resume slot: does an unfinished generic
   simulado claim the Home resume hero, or only ENEM/Praticar?
3. Post-APK first wave order: learning tuning (pretest/interleave/
   successive relearning) vs return-without-guilt (return mode/
   weekly closing) vs content (lei seca/redação/calendar)?
4. Calendar data: ENEM-only first, or ENEM + Fuvest/Unicamp/Unesp/
   UERJ/UPE from the start?
5. OER offline packs: accept CC BY-NC-SA non-commercial constraint
   permanently, or keep packs to own/original content only?
