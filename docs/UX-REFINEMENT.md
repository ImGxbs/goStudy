# UX Refinement — "where was I?" (2026-12-22)

Status: **implemented in this pass; verification in build environment;
device verification pending on Galaxy S24+.** Presentation/flow only:
no functionality removed, no data model, schema, or `.studyprofile`
changes. No APK in this pass.

Trigger (Gabriel, device feedback): the tabs still feel too complex
and he scrolls hunting for the current lesson. The declutter pass
fixed *which* tab owns what; this pass fixes *weight and anchoring*
inside each tab.

## Research synthesis (4 agents)

### Fundamentals
- One vivid hero per screen: gradient means "do this now"; everything
  else is neutral. ≤4 chunks in the first viewport, one primary CTA.
- Progressive disclosure, max 2 levels; equal-weight cards overwhelm.
- One UI viewing/interaction areas (title/hero up top, actions in
  thumb reach); Material navigation bar / HIG tab bars: 4 labeled
  tabs is correct and stays.
- Anchoring long paths: auto-scroll the current item to 30–40% of
  the viewport, collapse completed, expand only the current module,
  sticky module header, floating "back to current lesson" pill,
  state-coded rows (icon + text, never color alone).
- Sources: NN/g (visual hierarchy, scrolling/anchoring), Material
  Design navigation bar + progressive disclosure guidance, Apple HIG
  tab bars, Samsung One UI layout (viewing vs interaction area),
  Duolingo path-redesign engineering/design blog.

### Reference apps
- **Duolingo**: current node anchored on open + floating return
  button; reject hard locking of future content.
- **Khan Academy**: 3-level progress (subject/module/lesson) and an
  explicit "review" state distinct from done/not-started.
- **Descomplica**: "today" framing on Home; reject manual plan setup.
- **Gran**: exact-point resume; end-of-lesson chain into the next
  activity (lesson-end → next in 1 tap).
- **Estratégia**: "Mesa de Estudos" desk metaphor — today's desk, not
  the whole library, on Home.
- **Netflix**: continue row with progress bars; cap rows per surface.
- **Spotify**: familiar first; Home ≠ Library (Home is today,
  library lives in its own tab).
- **YouTube**: progress bars everywhere but no continue surface —
  cautionary tale; bars without a resume anchor don't solve it.
- **Anki**: due counts + "Study Now" direct start.
- **Quizlet**: progress cards deep-link *into the activity*, not to
  a hub that makes you tap again.

### User-feedback evidence
- "Where was I?" is the #1 friction (Duolingo Path backlash over
  scrolling to find your place; RiseGuide continue; Gran/Descomplica
  BR complaints about losing the thread).
- Equal-weight vivid cards read as a wall; hierarchy must be visible
  in size/color, not just order.
- Guided default + escape-hatch index (search/jump) beats either
  extreme.
- ≤5 labeled tabs; don't split one session across tabs.
- Progress must be legible as x/y, not only a bar.
- Tap budget: app-open → studying = 1 tap; lesson-end → next = 1 tap.

### Internal audit (quantified, before this pass)
- Home: 9–13 surfaces, ~1700dp ≈ 2.4 screens (declutter spec was
  ~880dp). Flashcards carousel started ~1190dp down; Questões do dia
  / Agenda ~1500dp (screen 3).
- Hero tap did **not** open the lesson: 2 taps, highlight row
  thousands of dp down the subject screen, no scroll-to-highlight.
- Subject screen: every module expanded, lesson rows 140–160dp,
  current lesson after 4 modules ≈ 5000dp of scroll.
- Matérias in catalog order, all cards equal vivid weight.
- Scroll-restore trap: one shared `subject-lessons` key for every
  subject; hubs restored mid-scroll instead of landing on the hero.
- Three competing "continue" primaries on Home (hero, Estudar agora,
  Continuar de onde parei) plus Meta/Busca/Foco duplicates.
- Done states rendered at full card size.
- Praticar hub was the cleanest surface and is the model: one hero,
  one 2×2, one discreet tools row.

## Options debated

1. **Path UI (Duolingo nodes) for subjects** — rejected: goStudy
   lessons are long videos with roles/submodules; a node path hides
   titles/durations and fights the approved card language. Chosen:
   anchored list with collapse (same anchoring benefit, titles stay).
2. **Hard-lock future modules** — rejected (Duolingo backlash;
   automation-first autonomy). Future modules collapse to headers
   but expand on tap; nothing is locked.
3. **Remove flashcards carousel from Home** — rejected: due cards are
   "today" (Anki). Chosen: shrink it, move it up, header/second tap
   starts the review session directly.
4. **Bottom-sheet lesson player vs modal** — kept the existing modal
   player; the fix is *reaching* it in 1 tap, not restyling it.
5. **Sticky header via `stickyHeaderIndices`** — rejected: the Screen
   shell animates one surface; indices would fight transitions.
   Chosen: overlay sticky bar + floating pill driven by the shell's
   own scroll state (no parent re-render per scroll frame).
6. **Resume vs continue-lesson as hero when both exist** — exact
   resume (unfinished session) wins the hero: it is the most
   specific "where was I". Continue-lesson becomes the secondary
   row; Estudar agora (guided) is secondary when no resume exists.
   A lesson-kind resume that *is* the continue lesson never
   duplicates.
7. **Deleting Busca/Foco/Meta from the app** — rejected: one address
   each instead (Busca → Estudar › Mais + global search section;
   Foco → Progresso › Pomodoro; Meta-exam → Progresso › Mais;
   backup reminder → Progresso › Mais). Escape hatch preserved.

## Chosen design

### Rules (apply everywhere)
- **Gradient = do this now.** ≤4 vivid surfaces per hub (hero + up
  to 3); everything else is the compact neutral card (~104–120dp).
- **One primary CTA per screen**; secondaries are rows, not cards.
- **Done compresses** to a one-line row (check + label + x/y).
- **Progress is x/y + bar** on subject/module/lesson surfaces.
- **State chips, never color alone**: não iniciado / em andamento /
  concluído / revisar (revisar = active practice errors in module).
- **Hubs always land on the hero** (scroll top); sections keep
  scroll restore; subject screens anchor, never restore.
- **1-tap budgets**: hero → lesson player; Questões do dia → session;
  flashcards header/second tap → review; lesson-end → próxima aula.

### P0 — Home = today (≤ ~950dp)
Greeting + streak (once) + gear; hero zone (resume > continue
lesson > first-use goal > all-done; Estudar agora / continue as the
single secondary row); Meta do dia as a compact strip (ring + x/y,
streak not repeated); flashcards carousel (shorter, header action
starts review); Questões do dia + Agenda as compact cards (daily
starts the session directly); done states as one-line rows.
Removed from Home: Busca, Foco, Meta-exam card, full-size daily-goal
card, backup card (addresses above). Conditional one-liners only:
assembly chip, achievement row, onboarding (replaces hero zone on
first use).

### P1 — Lesson access
- Hero tap (Home + Estudar) opens the lesson player directly;
  non-YouTube lessons keep external open.
- Subject screen opens anchored: current lesson at ~35% viewport.
  Only the current module expanded; completed modules = one-line
  summary (expandable), future modules = collapsed headers
  (expandable, never locked), completed lessons = compact rows.
- Sticky current-module header once scrolled past it; floating
  "Voltar à aula atual" pill whenever the current lesson is
  off-screen (either direction).
- State chips + progress bars on lesson/module/subject cards.
- Matérias sorted in-progress first (by recency), not-started next,
  completed last as neutral compact cards.
- Scroll-restore keys per subject; hubs land on hero.

### P2 — Hierarchy
- Compact neutral `FeatureCard` variant (~112dp) + `DoneRow`.
- Ferramentas grouped with headers: Revisar / Criar / Simular / Ver.
- One address per function (dedup Meta/Search/Focus/Settings/
  Estudar agora); subject flashcards scoped to the subject.
- End-of-lesson chain in the player: Próxima aula (primary),
  Praticar / Revisar flashcards (secondary).
- Escape hatch stays: global search/jump index in Estudar › Mais.

### Preserved
4 tabs; all functionality reachable; 8 themes; animations +
reduced motion; automation-first zero marking; tap subject →
lessons; answers hidden before attempting; keyless; i18n parity
(pt-BR/en-US); ≥48dp targets, labels, font scale; featured hero
never empty.

## Metrics (modelled from component min-heights, S24+ ~700dp viewport)

| Surface | Before | After |
| --- | --- | --- |
| Home height | ~1700dp / 2.4 screens | ~900dp / ~1.3 screens |
| Flashcards carousel start | ~1190dp | ~500dp |
| Questões do dia start | ~1500dp (screen 3) | ~760dp |
| App-open → lesson playing | 2 taps + up to ~5000dp scroll | 1 tap, 0 scroll |
| Subject open → current lesson | up to ~5000dp scroll | anchored at 35%, 0 scroll |
| Questões do dia → session | 2 taps (hub, hero) | 1 tap |
| Flashcards → review session | 2–3 taps | 1 tap (header) / 2nd tap on card |
| Lesson-end → next lesson | close + hunt + tap | 1 tap (Próxima aula) |
| Vivid surfaces on Home | 6–9 | hero + carousel (+daily compact) |

Heights are layout-budget estimates from min-heights/gaps in code
(unit-tested budget in `ux-logic`), not device measurements.

## Implementation map
- Pure logic + tests: `apps/mobile/src/ux/ux-logic.ts`
  (hero selection, done compression, module collapse/expansion,
  lesson/module state, subject sorting, anchor math, scroll-restore
  decision, next-lesson chain, review-topic derivation, Home
  height budget).
- Shell: `Screen` gains anchor scrolling, floating return pill,
  sticky overlay, hub-lands-on-hero; `FeatureCard` compact variant
  + progress; `DoneRow`; `HeroCard` progress bar.
- Screens: Home, Estudar hub + Matérias + subject lessons, Praticar
  Ferramentas grouping + daily/flashcards direct-start params,
  Progresso hub compact secondaries + Mais addresses, lesson player
  end-of-lesson chain.
