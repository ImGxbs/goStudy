# Next front 2 — proposals (2026-12-23)

**Status: PROPOSAL ONLY.** Gabriel chose "Pesquisa e propõe a próxima
frente" after UI A+B, theory package 1+2+3+4+8+10 and the new Home
(1229 tests). Nothing here is implemented or authorized. Five parallel
research passes: learning, Brazilian reality, content, product gaps,
verification/launch safety. Sketches:
`workspace/imagine_media/next-front-1-brasil-real.webp`,
`next-front-2-foco-andaime.webp`, `next-front-3-volta-leve-dados.webp`.

## Where goStudy stands

Stages 0–10, Refinements 1+2, vestibulinhos, Primeira vitória,
learning loops, APK 0.1 built (1.1.0/2, install not yet confirmed),
first external ETEC user, AI distractors, math notation, UI A+B
(cor e ritmo + sessão viva), theory package, Home in the approved
layout. Expo Go until the next version's MVP (Gabriel).

Consensus: **not behind on headline features.** New context: MEC Enem
is free/official with >1M users, so "free for ENEM" is no longer the
differentiator. Defensible edge: no account/gov.br, truly offline,
zero marking, vestibulinhos + concursos beyond ENEM, data only on
device. Gains now: (1) a real January deadline window, (2) learning
mechanism depth, (3) proving what was built on real/low-end devices,
(4) content that survives offline and can be corrected without a new
build, (5) distribution without a server.

Guardrails: automation-first, answers hidden pre-attempt, keyless,
no paywall/guilt/manual flows/mandatory cloud, 4 tabs, island
transparency intended, license honesty. Effort S ≤1 session, M 2–3, L 4+.

---

# Ranked fronts

## 1. Brasil real — pacote de janeiro + economia de dados ⭐ recommended
**Impact: very high (irreversible loss) · Effort: S–M + curation**

Only front with an external clock: ETEC classification 11/01/2027,
1st call 13/01, enrollment only 14–15/01; ENEM result 18/01, Sisu
19–23/01 (5 days), waitlist requires active opt-in 29/01–02/02.
Prouni/Fies 2027 had no candidate edital as of ~18/12/2026 — the
perfect test of anti-invented-date design. The external ETEC user can
validate this for real.

Scope (narrow first):
- Deadline copilot only ENEM + Sisu/Prouni/Fies + ETEC, filtered by
  track. Plain-language checklists ("isenção aprovada não é inscrição
  feita", "redução da ETEC não inscreve você", "lista de espera do
  Sisu exige clicar", "teste seu gov.br antes"), documents, official
  link, reminders D-30/7/1/last-day outside school hours
  (Lei 15.100/2025), Brasília time explicit + local conversion.
- Three date states, never a fourth: **confirmada** (edital + source
  + "verificado em"), **aguardando edital** (no countdown; at most
  "em 2026 foi no fim de janeiro — referência, não promessa"),
  **encerrada** (auto-expires). Never store gov.br password or laudo.
- Data/storage economy as default: Wi-Fi-only downloads on by
  default, MB shown before spending franquia, per-module packs,
  text/audio alternative to video, storage meter + 1-tap cleanup,
  "franquia acabou" queue for next Wi-Fi. 87% of classes D/E are
  phone-only; 52% of prepaid users ran out of data in 3 months.
- Plain language + edital glossary (16% of youth functionally
  illiterate, INAF): isenção, deferido/indeferido, convocação, cota.
- Curation warning: deadlines need a named owner reviewing editais
  weekly in season. Without that, ship checklists without dates.

Then in same front: Modo calmo (UI direction C) + simulado extra
time (0/+30/+60 like ENEM, "treino com meu tempo" vs "simulado fiel")
+ offline TTS "ouvir a questão" (never reads gabarito pre-attempt).
TDAH+TEA ≈58% of ENEM specialized attendance.

## 2. Foco + andaime que some + volta leve (theory 5+6+9, +7)
**Impact: high · Effort: M**

- **Modo Foco Mayer/CLT (5):** neutral reading surface, one CTA,
  trap feedback beside the chosen alternative, segmented explanation.
  Signaling only on structure and after attempt (never leaks answer).
  Mayer lab medians: coherence d=0.86, signaling 0.69, contiguity
  0.82 — plan for modest real effect.
- **Fading adaptativo v2 (6):** per-skill ladder completo → falta o
  último passo → faltam 2 → isomórfica oficial → independente;
  advances on unaided success, regresses one rung after confident
  error, vanishes for advanced (expertise reversal d≈+0.51/−0.43).
  Needs S audit of stored-explanation coverage first.
- **Volta leve (9):** absence ≥3 days → exact resume + 3–5 min
  session, backlog redistributed with daily cap, no debt counter.
- **Retenção visível (7):** "volta em ~12 dias · memória estável",
  real 7/30-day retention with n minimum, one action; wire existing
  calibration multipliers into `dueAt`.
- Embedded small: delayed JOL (≤3 items, allocation not memory gain),
  generative retrieval pilot in Revisar (cover options on short
  questions, cloze from flashcards, confusable pairs blocked→
  interleaved; successive relearning spaced, never massed — repetition
  was the external user's complaint).

## 3. Verificação real rumo ao MVP
**Impact: high (trust) · Effort: S–M, partly Gabriel/device**

1229 tests prove logic, not phone — already bit 5×. UI A+B, theory
package and new Home are unverified on device; APK 0.1 install still
unconfirmed and code already passed it.
- **Signing-key backup in 2 safe places — irreversible-risk gate**
  (Gabriel manual, minutes; loss = never update installed app).
- Freeze → one ~30-min S24+ script (Now Bar, island morph, Home,
  back matrix, blur, card stack, typography) + external ETEC retest
  as second real device.
- Low-end budget measured on 4GB/60Hz (Galaxy A06/Moto G05 class):
  cold start, RAM in simulado, frame time; zero FlatList today
  (ScrollView + growing slice) — FlatList + SQL pagination if over.
- Recovery drill on disposable profile: corrupt DB, auto-backup SAF
  fallback, migrate 1.0.0-era DB. Profile import retest stays
  deferred by Gabriel — surfaced, not pushed.
- TalkBack traversal + font 200% (some `maxFontSizeMultiplier=1.2`
  caps contradict it); offline/providers-dead drill; decide update
  channel (OTA vs manual APK) before first keyless-provider incident;
  bank non-commercial license positioning before any public release;
  dead sound setting: bundle audio or hide it.

## 4. Conteúdo vivo offline — manifesto + pacote por aula
**Impact: high · Effort: M**

- Signed static content manifest (static hosting, no own server/
  account): version, pt-BR changelog, MB, SHA-256, min app version,
  Wi-Fi/opt-in download, rollback, fail-closed. Per-module deltas,
  host allowlist. Content update, not code update.
- Video health: maintainer audit publishes dead IDs + precomputed
  substitute per lesson slot; slot identity (module+subtopic+role)
  preserves progress when video swaps.
- Offline per-lesson pack pilot (ETEC first): 1-screen summary +
  worked example + 5 flashcards + structured mind map, own/generated
  from subtopic — never video transcript; official questions stay
  runtime-fetch + local cache, never inside redistributable pack.
- Lei seca 16 → ~150–300 articles (law text not copyrightable,
  Lei 9.610 art. 8º IV) with literal cloze + version date.
- Catalog surgical pass (call it v4): named residuals, EM×EF level
  chip, questions/flashcards proportional to module width, concursos
  by 2–3 archetype cargos. PDF parser pilot on official CPS ETEC
  archive before promising civil concursos (yield measured, L).

## 5. Distribuível sem servidor + material próprio
**Impact: high · Effort: S (share) / L (material)**

- Shareable progress card 1-tap local image (no comparative score/
  ranking) + 1-page report for parent/teacher generated by student
  (no account/surveillance) — works in Expo Go now.
- Challenge-by-file: 5 questions/same simulado via WhatsApp/Bluetooth,
  import, solve offline, return result card. Viral without backend.
- Widget + app shortcuts designed now, built in MVP APK package
  (impossible in Expo Go).
- Own material → ready module MVP: photo 1–3 pages or paste text →
  summary + 5 flashcards + 3 questions, answers hidden, quality gate,
  deterministic cloze fallback when keyless AI fails. Biggest
  remaining functional gap (Quizlet Magic Notes, paywalled there).
- Handwritten essay by photo (MEC Enem/Descomplica already do it):
  photo → editable transcription → existing C1–C5; image discarded.

## 6. Redação ecossistema
**Impact: high ENEM, medium overall · Effort: M**

Write → correct → rewrite only weak paragraph → diff → re-score that
competence; deterministic pre-checks before AI; theme bank (official
past themes + own), repertoire cards teaching productive use; own
annotated models C1–C5 — never embed copied nota-1000 essays or INEP
cartilha texts as if free. No credits/monthly limits.

## 7. Windows (Stage 12) — defer with triggers
**Impact: low now · Effort: L**

~10% of D/E homes have a computer; audience is mobile-first by
necessity. Revisit after Android MVP distributed + repeated real
demand for long essay/big-screen simulado. Cheap bridges already in
fronts 5 (report PDF, printable pack, profile export/import).

---

# Explicitly NOT to do

Paywall/credits/lives/leagues/rankings/friend-streak backend, guilt
notifications, confirmshaming, random reward, cliffhanger, mandatory
account/cloud, gov.br login or laudo storage, invented dates,
scraping competitors/QConcursos, YouTube downloads/transcripts,
copied nota-1000 essays, low-quality Libras avatar, manual marking/
prompt/review flows, community moderation now.

# Recommendation

**Front 1 first, January package slice (ETEC+Sisu) + data economy:**
it is the only front whose value expires in ~3 weeks, the external
ETEC user is a real validator, and data economy is the best
impact/effort item anywhere with zero curation. In parallel, the
signing-key backup (Front 3 gate) whenever Gabriel can. Front 2 is
the best pure learning step next; Front 3 freeze script before any
MVP APK.

Options to present: Brasil real — pacote de janeiro + dados ·
Foco + andaime + volta leve (5+6+9) · Verificação real rumo ao MVP ·
Conteúdo vivo offline.
