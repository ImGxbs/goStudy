# Speed & fluidity — 2026-12-22

Gabriel chose "Velocidade e fluidez", with animations at the user's
display refresh rate (S24+ 120Hz; also 60/90/144Hz phones), fluid
and satisfying, never jank. Three parallel audits (startup/render,
data/SQLite/bundle, lists/images/rich-text) + implementation below.
No behavior change intended anywhere.

## Refresh-rate approach (honest)

- Every animation was already `Animated` native-driver,
  transform/opacity only (21/21 timing/spring/loop calls audited).
  The native driver runs on the UI thread and is sampled at the
  display vsync: a 320ms tab transition is 19 frames at 60Hz, 29 at
  90Hz, 38 at 120Hz, 46 at 144Hz — same duration/curve/feel,
  denser sampling on high-rate panels. No hardcoded 60fps
  assumption existed (no frame-count durations, no JS rAF loops);
  `motion-logic.ts` now documents/tests this (`frameBudgetMs`,
  `animationFrames`, `refreshTierFor`, `tierEffects`).
- RN/Expo Go exposes no reliable refresh-rate API, so tiers are
  capability-based: constrained (low-end signal or reduced motion)
  degrades blur/specular/ambient/stagger/tab-travel/press-spring to
  protect weak/60Hz frame budgets; standard/high keep full effects
  at native rate. Wired: low-end tab = short crossfade only, press
  return = 90ms timing instead of spring, entrance/feedback already
  collapsed under low-end, blur/specular/ambient already gated.
- Reanimated 4.8.1/worklets exist only transitively in the lockfile
  (expo-router drawer chain); they are not a direct dependency and
  adding the babel plugin + direct dep risks Expo Go SDK 58 for no
  gain here — every pattern in the app is transform/opacity, which
  the native driver already runs off the JS thread at vsync.
  Decision: stay on native-driver Animated; revisit only if a
  gesture-driven animation needs worklet physics.
- Haptics fire on press-in/feedback start (synced with motion
  start), reduced motion respected everywhere, animations
  interruptible (new value replaces running animation).
- Expanded flashcard flip gained `perspective: 900` (real-card
  depth) and a single memoised PanResponder.

## Bottlenecks found → fixes

1. **Loaders re-read full tables 3–5× per focus** (Home composed
   loaders each re-ran loadStudyData/loadPracticeData; Estudar ~4×
   study + 1× practice). Fix: in-flight dedupe
   (`services/inflight.ts`) for study/practice/planning/performance
   loaders — concurrent callers share one load, entry clears on
   settle (no TTL, no stale data). Tested.
2. **Per-instance reduced-motion**: every pressable did
   AccessibilityInfo + listener (~400 on a 30-card list). Fix:
   single `ReducedMotionProvider` at root, context consumers.
3. **GlassSurface second render**: every surface scheduled
   rAF→setState even without blur. Fix: arm only when native blur
   will actually mount.
4. **Math parsed 2–3× per render** (parse + hasMath + spoken, each
   a full parse; ~0.8ms desktop per stem, texto-base ~1.5ms/parse).
   Fix: node-derived `nodesHaveMath`/`spokenMathNodes` + 256-entry
   LRU parse cache. RichText parses once.
5. **Cold start contention**: auto-backup + YouTube refresh +
   video-health fired immediately, competing with Home loaders.
   Fix: deferred + staggered (1.5s/4s/7s timers).
6. **Timers**: FocusOverlay ran full planning load (7 tables)
   every 1s → timer-only load; Pomodoro tick 500ms→1000ms
   (second display).
7. **Question bank**: faceted counts (50–100 full scans) computed
   with sheet closed → gated on sheet open; search filtering via
   `useDeferredValue` instead of every keystroke.
8. **Carousel**: onScroll throttle 16 setState re-rendered Home →
   `onMomentumScrollEnd` only.
9. **Resume writes**: one SQLite write per draft keystroke →
   coalesced latest-only 400ms, profile drain flushes pending.
10. **Exam draw** parsed whole bank payloads → light-id draw,
    parse only chosen 40–60.
11. **Bundle**: icon barrel import shipped 19 icon fonts (~3.9MB
    in APK) → deep import of MaterialCommunityIcons only;
    `sideEffects: false` on workspace packages for tree-shaking.
12. **SQLite pragmas**: synchronous=NORMAL, cache_size=-8000,
    temp_store=MEMORY (WAL already on).
13. **Memo**: Chip/ListRow/ProgressBar memoised (app had zero
    `React.memo`).

## Metrics (VM-measurable)

- Hermes bundle: 7,495,106 → 7,312,598 bytes (-182,508, -2.4%).
  Export assets: 4.1MB/45 files → 1.4MB/27 files (icon fonts).
- Loader calls per Home focus: study/practice tables 3–5× → 1×
  shared in-flight load each.
- AccessibilityInfo listeners: per-pressable (~400/list) → 1.
- Math parses per stem render: 3 → 1 (0 on cache hit).
- Focus overlay: 7-table load/s → 1 meta read/s.
- Icon fonts in bundle: 19 sets → 1 set.

## Honest remaining / device-only

- No FlatList conversion this pass: windowed slices (30/12) remain;
  bank/flashcards FlatList + SQL pagination is the next structural
  step, needs Screen variant with ListHeaderComponent.
- FPS/frame times, cold-start ms, blur cost: only measurable on
  S24+ (120Hz) and a weak 60Hz/4GB device; VM numbers are counts
  and bundle bytes, not frame proof.
- expo-image adoption deferred (new dependency; RN Image cache is
  acceptable until lists virtualize).
- Home still loads many aggregates per focus (deduped, not lite);
  SQL aggregate loaders are future work.
