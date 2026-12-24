# Question Bank Redesign — Proposals

Status: proposal only (2026-12-22). Gabriel: "Temos que melhorar a tela do banco de questões, ela é muito complicada para o usuário, cheia de opções". Nothing implemented; awaiting his choice.

Sketches (goStudy base style):
- Option A: `workspace/imagine_media/question-bank-option-a-preset-first.webp`
- Option B: `workspace/imagine_media/question-bank-option-b-by-subject.webp`
- Option C: `workspace/imagine_media/question-bank-option-c-search-first.webp`

## Audit of the current screen

Code: `apps/mobile/src/components/learning/question-bank.tsx` (804 lines), entry via Praticar → Ferramentas (card #5 of 22, grouped under Criar, subtitle "Nova questão").

- **14 filter dimensions, nothing behind disclosure**: search, disciplina, tópico, dificuldade (4), tipo (6), banca, ano, órgão, cargo, área, estado (4), comentário (3), tag, só marcadas + Limpar filtros + saved presets inside the same card. Fixed minimum 19 chips + search + subjects; realistic profile 50–150+ chips in one always-expanded card.
- **First screen**: title, "Nova questão" (the primary button), search, first subject chips — roughly 9–13 tappables, **zero questions, zero Resolver buttons**. First question starts ~2 viewports down (best case) to 3–4 (realistic); its Resolver another ~250–400dp below.
- **Taps to solve**: Praticar → Ferramentas → scroll → Banco → scroll 2–4 viewports → Resolver; then the solve panel opens above the filter card with no scroll-to, so the student scrolls back up past the whole wall.
- **Per-card overload**: up to 30 cards (+5 "mais erra" duplicates), each with bookmark, tags editor, Resolver, Editar, Apagar at equal prominence (~175 card controls). Total page: ~200–330 interactive elements in one scroll, plus lists manager at the bottom modifying buttons at the top.
- **No active-filter summary, no result count** on the filter card; preserved filters can silently empty the list.
- **Duplication**: wrong questions ×3 (Revisar / Estado=Erradas+mais-erra / Caderno de erros), exam surfaces ×3 (Simulado / banca-ano filter / Provas+ENEM mock), add-question ×4, saved sets ×2 (presets vs listas). The bank competes with the 5 automatic Praticar modes instead of complementing them.
- **Inverted hierarchy**: creation is primary and above the fold; solving is the most buried action. Violates the app's own rules (gradient = do now, ≤4 chunks first viewport, 1-tap budgets, progressive disclosure max 2 levels — `docs/UX-REFINEMENT.md`).

## Evidence

Reference apps (public pages; taps inferred from documented steps):
- Brazilian concurso banks (Qconcursos, Gran, Tec, Estratégia) were born as filter wall + manual notebook and are all adding a guided layer on top (Central de Preparação/Treinador, Programa de Estudos, Guias, Trilhas). Descomplica/DescoQuest, Khan, Duolingo are born guided: 1–3 visible decisions, rest is goal default.
- DescoQuest: meta diária 1 tap, or matéria → dificuldade → quantidade (3 choices); error becomes reinforcement lesson. Gran Programa de Estudos: choose órgão/cargo once, then "Estudar" per block, relevance-ordered. Qconcursos guided notebook: up to 30 pre-selected, filter becomes editable residue of the preset.
- Complaints pattern: nobody complains about too few filters; they complain about zero results with no way out, filters not respected, not resuming where they left off, needing a tutorial, spending study time searching (Reclame Aqui/Play Store/Threads evidence).
- Fundamentals: one primary action (demote, don't delete); progressive disclosure max 2 levels, ~80% of tasks complete at level 1 (NN/g); presets/smart defaults from context, visible and reversible; search is escape hatch for explorers, hero only for known-item seekers; faceted search: promote 2–3 filters, counts per value, applied chips + clear all, batch-apply on mobile with count on the CTA (Baymard/NN/g, e-commerce magnitudes not transferable, mechanisms are).

## Option A — Preset-first / "Praticar agora" (recommended)

Sketch: `question-bank-option-a-preset-first.webp`

First screen, top to bottom (≤4 chunks, 1 gradient surface):
1. Gradient hero **Praticar agora** with plain-language summary from context — "ENEM · Matemática · Funções · não respondidas · 10 questões" — and white pill **Começar**. Session length 5/10/20 as small choice inside hero.
2. Three neutral intent presets, 1 tap each, straight into solving: **Do meu módulo**, **Revisar meus erros**, **Favoritas** (plus **Banca da minha meta** when goal has a banca, e.g. ETEC/ENEM).
3. Discreet row **Personalizar filtros** (subtitle naming contents: "Matéria, ano, dificuldade e mais", badge with active count).
4. Discreet row **Buscar assunto ou questão**.

Filters live in one bottom sheet (level 2, the only disclosure): accordion sections ordered by usefulness (matéria/assunto → estado → dificuldade → banca/ano/órgão/cargo/área → tipo/comentário/tag/marcadas), counts per value, zero-count disabled, applied chips removable + Limpar tudo, sticky footer gradient **"Começar com 10 de 128 questões"** — applying and starting are the same tap. Zero results names culprit filters with one-tap broadening. Saved presets move inside the sheet; listas move to Ferramentas/Ver or inside sheet footer; per-card Editar/Apagar/tags collapse behind "···" on a compact results list only reachable via search/personalizar; "Nova questão" leaves the bank (already in Ferramentas → Criar). Bank entry reframed: Ferramentas → Revisar group or direct Praticar row, subtitle "Resolver questões", not Criar/"Nova questão".

Metrics: bank-open → question 1 = **1 tap, 0 scroll** (today: scroll 2–4 viewports + tap + scroll back). First viewport tappables ~6 (today 9–13 with zero solving). Target ≥80% sessions start without opening sheet.

Tradeoffs: defaults must actually be good and summary sentence must make invisible choices legible, or students distrust the session. Power users take 1 extra tap to reach facets.

## Option B — Browse by subject

Sketch: `question-bank-option-b-by-subject.webp`

First screen: subject card grid, in-progress first; current subject gradient with module, question count, progress x/y and Continuar; others neutral with counts. Tap subject → modules with counts → start session pre-scoped; filters only inside a subject, in the same sheet as Option A. Personalizar filtros row at bottom.

Metrics: 2–3 taps to question 1, 0–1 scroll. Recognition over recall, teaches taxonomy, reuses Matérias language.

Tradeoffs: duplicates Estudar → Matérias (one-address rule); still asks student to choose content the app could choose; weakest automation fit. Good if Gabriel wants the bank to feel like a library shelf.

## Option C — Search-first + promoted chips

Sketch: `question-bank-option-c-search-first.webp`

First screen: search field hero, chip row (matéria, estado, dificuldade + Filtros (n) opening the sheet), result count + Limpar, compact question rows (meta line, prompt preview, bookmark, Resolver pill). Card management behind "···".

Metrics: known-topic intent = type + 1 tap; explorer intent = still must invent vocabulary or browse list. Scroll to first Resolver = 0 (rows visible immediately).

Tradeoffs: blank-box problem for explorers; results-list browsing invites preview/review behavior goStudy rejects (answers stay hidden, but choosing each question is manual work); closest to Gran/Qconcursos classic — the model users complain about. Best only if usage showed students arriving with specific topics.

## Recommendation

**Option A surface + Option C sheet mechanics + Option B subject browsing reachable inside Personalizar/search.** Mirrors the pattern already chosen elsewhere: guided default + escape-hatch index. Preserves all power filters behind one labeled disclosure, answers hidden until attempt, automation-first, gradient = do now, 4 tabs unchanged.

Success checks after implementation: tap budget 1 on default path; ≥80% sessions without opening sheet; time-to-first-question and zero-result rate before/after; ≤1 filter trip per session; first viewport ≤4 chunks, exactly 1 gradient surface.

Sources: NN/g progressive disclosure and applying-filters; Baymard faceted-search summaries; Qconcursos/Gran/Tec/Estratégia/Descomplica help and product pages; Khan/Duolingo getting-started; Reclame Aqui/Play Store complaint evidence. Full URLs in research notes summarized above.

## Implemented — combined design (2026-12-22)

Gabriel: "Mas e as coisas que o usuário está estudando? Será que é
possível unir as melhores coisas das 3 opções". Implemented the
combination, centered on what the student is studying:

- **Hero "O que você está estudando"** (A): continue-watching
  subject/module/lesson, lessons x/y + progress, plain-language
  summary (track · unanswered count), session size 5/10/20,
  Começar = 1 tap into a session scoped to the current module
  (subject fallback, goal/first-use states never empty).
- **Presets** (A): Do meu módulo, Revisar meus erros, Favoritas,
  Banca da minha meta (only when the goal track implies a banca —
  ENEM/ETEC/COTUCA/COTIL/IFES/Pedro II/EPCAR; never guessed), each
  with live count, 1 tap into solving, disabled-with-count at zero.
- **Suas matérias** (B): in-progress subjects first (current first,
  then recent activity), answered x/y + progress bar + Continuar
  tap into a subject session; all subjects behind one disclosure.
- **Search + promoted chips** (C): search field, Matéria/Estado/
  Dificuldade/Filtros (n) chips, removable applied chips, result
  count + clear, compact rows with Resolver visible while
  searching; card management (annotation/tags/edit/delete/list)
  behind a per-row overflow.
- **Filter sheet** (A/C): all 14 dimensions preserved, per-value
  counts against the other active filters (zero visible before
  tapping), saved presets inside the sheet, zero-result diagnosis
  naming the culprit filter with one-tap broadening, footer
  "Começar com 10 de N questões" — apply and start are one tap.
- **Dedup**: errors/favorites/saved sets one address each; Nova
  questão, most-missed detail and lists demoted to Mais opções;
  lists can start a session. Session runner with progress
  (Questão x de N), next on close, exit, back unwinds sheet →
  session → panel → form → disclosure.
- Logic: `apps/mobile/src/practice/bank-home-logic.ts` (+10 tests);
  i18n `bankHome` namespace pt-BR/en-US parity (47 keys).
- Sketch: `workspace/imagine_media/question-bank-combined.webp`.

Metrics: bank → question 1 = **1 tap, 0 scroll** (hero/preset/
subject; was scroll 2–4 viewports + tap + scroll back); search →
first Resolver = 0 scroll once searching; first viewport = hero +
size + presets (1 gradient surface; was 9–13 tappables, zero
questions, zero Resolver). Verified: typecheck 8/8, lint 8/8,
972 tests + 1 skipped, expo export Android OK. Not yet verified
on device (S24+ checklist in delivery report).
