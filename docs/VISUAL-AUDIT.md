# Visual audit — all screens (2026-12-22)

Gabriel chose "Auditoria visual de todas as telas" after finding on his Galaxy
S24+ (Expo Go SDK 58): question font huge, flashcard giant/empty, text
clipped/overlapping, button labels wrapping syllable by syllable. Five
parallel audits (Home/Estudar, Praticar/bank/simulados,
Progresso/agenda/settings, modals/player/essay/photo/AI, themes/shared +
font scale 1.3 + English) plus a systemic-fix pass. Everything confirmed was
fixed; this document is the screen-by-screen record.

Method: code/layout-math audit at ~360–412dp width, font scale 1.3 (in-app ×
OS multiply), pt-BR and en-US longest strings, 8 themes. Layout math: screen
padding 24×2 + card padding 24×2 ≈ 264–316dp usable; a normal AppButton
consumed ~76dp of chrome, starving labels in 2–3-across rows.

## Systemic root causes (fixed in shared layer)

| Pattern | Fix |
|---|---|
| Button labels syllable-wrap in narrow rows | `AppButton` width-aware: measured <168dp auto-compacts (padding xs, icon 16, label font, ≤2 lines, fit-to-width); full-width keeps vivid pill. `gridRow/gridItem`, `OptionRow`, `Notice` get `minWidth:0`/`flexShrink` |
| Giant/empty cards | HeroCard 248dp floor only with CTA/badge/progress (else 176); FeatureCard vivid floor 176→152, tighter padding; CardRow odd item spans full width (no empty spacer half); achievement/theme grids `maxWidth:49%` (last item no longer stretches) |
| Height %/flex traps | Home flashcard carousel height now budgets OS font scale; expanded flashcard budgets card+controls+insets with scroll fallback; filter sheet ScrollView `flex:1` (CTA pinned); lesson player loading is an overlay, not a second 16:9 box |
| Hero tokens for body text | None remaining: display/title only for screen/hero titles, score numeral, clocks (fit-to-line); question reading tokens unchanged; heading growth capped 1.15× like display/title; error-boundary raw sizes → tokens |
| Liquid Glass AA over scrolling content | Floating island/FAB/pill surfaces darkened to AA over white content (muted 4.65:1, white 5.24:1) while staying translucent (<0.6 alpha); selected/filled glass blue AA |
| Invisible progress/borders | ProgressBar fill default `primary` (was `islandSelected`, 1.0:1 in Material); chip/outlined/field borders ≥3:1 in all 8 themes; TextField focus border + whole-field tap focuses |
| Chip overflow / TalkBack | Chip `maxWidth:100%`, interactive `minWidth:48`, optional radio role; Segmented `radiogroup`+`radio` in all themes; ListRow value ≤45%, SectionHeader action ≤45%, FAB ≤88%, missing lineHeights added |
| Keyboard | Android `adjustResize` verified — KAV stays undefined (double-shrink would break island padding); multiline TextField capped ~200dp with internal scroll; `scrollToTop` added to screen scroll API |
| RichText previews | `numberOfLines` previews cap images at 120dp, first figure only; full question unchanged (440dp) |

## Home (Início) & Estudar

- Flashcards carousel clipped again at OS font 1.3 (height ignored OS scale) — fixed, deck label full in accessibility label.
- Retention card (~500dp) pushed due flashcards down and duplicated meta strip — moved below flashcards + Questões do dia/Agenda.
- Matérias: ~10 vivid 176dp gradient cards (budget blown) — only first not-completed vivid, rest compact. Same for GoalPicker tracks/vestibulinhos and Catálogo explore cards.
- ModuleHome: every module fully expanded (thousands of dp) — only next module expanded by default, others Mostrar mais/menos.
- Subject lessons: module title squeezed by chip (syllable wrap), up to 6 full chips/row, duplicate state chip, nested Pressables, duplicate SummaryPanel — header wraps, small chips, toggle is sibling, summary renders once.
- Lesson player: double 16:9 box while loading, close only at bottom, next-lesson full title as button label, side-by-side buttons syllable-wrap, eternal spinner without videoId, Android inset double-count — all fixed.
- Descobrir thumbnail fixed 180dp distorted — 16:9 cover. Meta strip/focus clock shrink guards; guided-session skip/pause compact; topic indent capped.

## Praticar, question bank, simulados, error notebook, placement

- Advancing a question didn't scroll — new stem born off-screen (all session types). Scroll-to-stem/result added everywhere; bank Resolver/Editar scrolls to panel.
- True/False side-by-side and Anterior/Próxima, Finalizar overflow, expanded bank actions overflow — stacked/compact, short labels + full accessibility labels.
- Generic simulado: 60-chip map before stem, stem without QuestionStemCard — map after alternatives, stem card with inset base text.
- Bank result rows rendered full prompt + 440dp image — plain-text 3-line preview; filter sheet safe areas; odd preset full width; duplicated subject value removed.
- Praticar home 5 gradient surfaces — hero only vivid, modes compact. ENEM home empty 248 hero + odd quick-mock half card — Card header + full-width compact; essay card moved after answer card.
- Vestibulinho coverage paragraph inside a chip pill → Notice; placement incidence paragraph-chip → caption, module title first.
- Results rendered 40–90 full questions — windowed 10 + Mostrar mais; error notebook groups windowed 5; question-map chips announce "Questão x de y, respondida/pendente".
- Essay self-grade pairs, question form pairs, matching chips — stacked/compact/small.

## Progresso, agenda, Pomodoro, settings, profiles, onboarding

- Pomodoro/focus clocks wrapped at font 1.3 — fit-to-line, capped multiplier, centered.
- Task edit form below full list ("Editar looked like nothing happened") — form-first when editing/adding; same for goals and sessions forms; profile import password/preview moved above export card, Back at top.
- Progresso hub 5 vivid surfaces — hero only vivid. Desempenho chart printed ~585-char SR summary as visible caption — visual caption is date range, full summary stays accessibility label. Daily-goal ring column giant card — restructured; ring % fit-to-line.
- 3-across button rows (tasks, agenda nav, Pomodoro, backup, diagnostics) compact; notice texts flex; credits five competing heroes → label titles; long ListRow values → subtitle.

## Modals, sheets, player, essay, photo, AI, focus, match, expanded flashcard

- Expanded flashcard: backdrop Pressable made whole modal one TalkBack "Fechar" button; height ignored controls/safe-area (controls off-screen in landscape/split) — backdrop sibling, height budget + scroll fallback, translucent bars, deck label a11y.
- Filter sheet CTA floated mid-screen; applied chip showed check instead of close — flex scroll, close icon visible.
- Photo/Tutor/Recall 2-column grids syllable-wrapped at 1.3 — stacked full-width; busy texts flex; photo letterbox surface; recall field 4 lines.
- Essay reference card (themes+repertoire+C5) before editor pushed writing screens down — themes → editor → repertoire/C5.
- Match tiles: raw markdown/cloze showed the answer before pairing, TalkBack read text twice — reading tile, cloze blanked, single plain-text label.
- Focus overlay cut emergency exit in landscape/1.3 — centered scroll with insets. Reforço third action half-empty CardRow — full width.

## Themes / light / Liquid Glass / font 1.3 / English

- Contrast matrix extended: floating glass AA over white/black, progress fill and borders ≥3:1, all 8 themes (tests in `packages/theme/test/contrast-matrix.test.ts`).
- Already correct, verified: text AA matrix incl. muted on gradient and glass on ambient; question reading tokens; Liquid Glass anti-crash pattern (no BlurView inside own target); island labels; ≥48dp targets; light surfaces.
- Known unused: Liquid Glass `subjectPalette` 2.53:1 on card — not used by any screen; fix only if adopted.

## Preserved

4 tabs, gradient = do now budget, answers hidden pre-attempt (incl. match cloze blanked), automation-first (no prompt/marking), keyless AI, i18n parity (no new keys except previously added Virar/Flip; 2336 = 2336), 8 themes appearance-only, goStudy vivid default.

## Device-only checks (Galaxy S24+, Expo Go)

1. Font scale 1.3 (in-app + OS) pt-BR and en-US: 2–3-across buttons one/two lines, no syllable wrap, no layout flash on first measure.
2. Home: flashcard carousel no clip; retention card below today surfaces; Matérias/GoalPicker/Catálogo compact legibility in 8 themes.
3. Praticar/simulados: advancing scrolls to new stem; Anterior/Próxima legible; map after alternatives; bank preview 3 lines, filter sheet insets + CTA pinned.
4. Player: single 16:9 box with spinner overlay; top close reachable. Expanded flashcard landscape/split: controls reachable; TalkBack order deck → text → close → nav.
5. Liquid Glass over white cards: island/FAB legible and still glass. Material: progress bar visible, island pill aligned at 2-line label.
6. Essay field long text scrolls internally, CTA reachable with keyboard; Pomodoro/focus clock one line >1h.
7. TalkBack: Segmented radio, chart full summary, question map, credits headers, lesson-row toggle separate stop.
8. Daylight light themes: chip/outlined/field borders identifiable.
