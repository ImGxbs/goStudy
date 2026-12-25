# FlashList v2 — virtualized long lists (GitHub recommendations, stage 1)

Implemented 2026-12-24 after Gabriel authorized the sequential
GitHub recommendations. Scope: Shopify FlashList v2 where it
gives real benefit only. No other stage, no commit/push/APK —
Gabriel tests first.

## Dependency verdict (evidence)

- **@shopify/flash-list ~2.3.2** (resolved 2.3.3, MIT) — the exact
  pin in the installed `expo@58.1.4` package's
  `bundledNativeModules.json`. v2 is JS-only (no native module,
  no config plugin, no dev build) and New-Architecture-only;
  SDK 58 / RN 0.88.2 is New Architecture only, and the library is
  Expo Go compatible. Added to `apps/mobile/package.json` +
  lockfile (diff limited to this package; pnpm's atomic-write
  EPERM chown hit again in the build VM, so `package.json` was
  edited to match the lockfile specifier exactly, same as
  REFINEMENT2C). Metro Android export bundles it; the running
  tunnel Metro serves the new bundle (HTTP 200).

## Why not just drop FlashList into the sections

Every screen scrolled through one shell `ScrollView` with
`.map()` rows and a manual "show more" window (30/12 rows,
`listWindowSize`). A same-direction virtualized list nested in
that ScrollView renders every row — no benefit. So the two
highest-value lists now own scrolling:

- **Question-bank search results** (`question-bank.tsx`) — heavy
  RichText rows over the ~18k pool; the full filtered set is now
  scrollable, only the visible window mounts/recycles, and the
  manual "Mostrar mais" step is gone (automation-first).
- **Flashcard deck "Seus cards"** (`flashcards-section.tsx`) —
  same treatment; backs stay hidden until the per-card reveal.

Deliberately not migrated: subject modules/lessons (only the
expanded module renders, and the current-lesson anchor/sticky
header depend on shell measurement — high risk, low gain),
exam review / practice result reviews (bounded 10–60 rows,
already windowed), grids/carousels/chips (short or horizontal).

## How identity and behavior are preserved

- `Screen` gained an additive `scrollMode="child"` (default
  unchanged). In child mode the shell hands its title block,
  content padding (screen margin, island/Responder clearance)
  and scroll/layout handlers to the section via
  `useScreenListChrome`; `SectionFlashList`
  (`src/components/section-flash-list.tsx`) renders title +
  section content as the list header and the demoted blocks as
  the footer, with the same 12/16dp rhythm. Title scrolls away
  exactly as before; island/Responder overlays untouched.
- Scroll restore, sticky bar, return pill, scroll-to-field
  (keyboard) and scroll-to-top dispatch to the registered list
  scroller (`scrollToOffset`, absolute offset); anchor
  measurement converts viewport position + offset to content Y.
- `maintainVisibleContentPosition` is disabled so header height
  changes (solving panel, forms) shift content like the old
  ScrollView instead of chasing the offset.
- Recycling safety: row state stays id-keyed in the parent
  (`expandedId`, `revealedNotes`, `revealedBacks`, `overflowId`)
  and is passed via `extraData`; `RichText`/`TagEditor`/
  `QuestionAnnotationBar` are keyed by item id so a recycled
  cell can never show another item's image/note/tag state.
  Answers are never rendered before an attempt (unchanged).
- Accessibility: order is header → rows in data order → footer,
  identical to before; off-screen rows join the TalkBack tree
  as they scroll in (standard virtualization).
- Without chrome (tests/outside shell) `SectionFlashList`
  falls back to a stacked render of the same content.

## Verification

- Typecheck 8/8, lint 8/8 (0 errors; pre-existing warnings),
  prettier clean on touched files.
- Mobile vitest: 982 passed, 1 skipped, 1 pre-existing failure
  unrelated to this stage (`emphasis.test.ts` audit flags
  `home-flashcard-carousel.tsx`, untouched here).
- Jest component: 11/11, including new
  `section-flash-list.component.test.tsx` (title/header/rows/
  footer in child-scroll mode + stacked fallback). Jest setup
  gained `BlurTargetView` mock + `@shopify` transform pattern.
- `expo export --platform android` succeeds; tunnel Metro
  manifest + bundle verified live (200, FlashList included).

## Limits / device test checklist (Gabriel)

- Header contains text fields (bank search, flashcard manual
  form): typing must keep focus and the keyboard must not cover
  the field (scroll-to-field now targets the list).
- Bank: search a broad term, fling through results, expand a
  row's overflow, tap Resolver (panel opens above, scrolls into
  view), leave and return (scroll position restores).
- Flashcards: fling the deck, reveal/hide a back, open a card's
  overflow (tags/edit/delete), start a review from the header.
- TalkBack: swipe order through header → rows → footer.
- Visual: title/margins/island clearance identical to before;
  no "Mostrar mais" button anymore in either list.
