# Knowledge Web (goStudy 0.3)

Interactive, offline-first, cross-disciplinary knowledge map inside the
Study tab (`/study?section=knowledge`). No account, server, API key,
AI, new dependency, or database migration is required; it works in
Expo Go on Android.

## Architecture

Derived view over the existing catalog graph — no second catalog and
no second mastery system:

```text
catalog-data.ts (30 subjects / 138 modules / 386 subtopics)
  -> concept-graph.ts (554 nodes, aliases/synonyms)
  -> knowledge-web/knowledge-logic.ts
       relations, validation, search, filters, recommendations,
       deterministic layout, personal-state restore
  -> knowledge-web/knowledge-data.ts (initial curated package v1)
  -> knowledge-web/knowledge-service.ts
       honest evidence adapter, personal persistence, packages
  -> components/knowledge-web/knowledge-web-section.tsx
```

Catalog order is sequence, never a prerequisite. Prerequisites are
explicit, directional, editorially reviewed relations.

## Relationships and editorial policy

Three types: `prerequisite` (solid line + arrow), `complementary`
(dashed, same subject), `interdisciplinary` (dotted, cross-subject).
Every published relation carries source, destination, type,
bilingual pedagogical justification, provenance, validation status,
and editorial-review flag. Name similarity never creates a relation.

Initial package v1: 75 curated relations and 18 concise explanations,
balanced across mathematics, sciences, languages, humanities, and
exam subjects. Coverage is intentionally partial and labeled as such
in the UI; quality over quantity. Nodes without relations remain
visible with a dashed outline.

Automated validation (`validateKnowledgePackage`) rejects: invalid
format/version, incompatible catalog version, missing/duplicate IDs,
missing endpoints, self-relations, missing justification/provenance,
unvalidated relations, unreviewed prerequisites, same-subject
"interdisciplinary" or cross-subject "complementary" relations,
duplicate/contradictory relations, prerequisite cycles, and invalid
explanations. An invalid package is never published or installed.

## Node icons

Every subject has its own distinct icon (catalog `icon`, all 30
different — EF subjects no longer reuse the EM glyph, Espanhol no
longer shares Inglês's), and every one of the 138 modules
(disciplinas) has its own icon distinct from its siblings
(`src/knowledge-web/knowledge-icons.ts`, keyed by catalog module
id, subject-icon fallback for future modules). Subtopics inherit
their module icon smaller. The glyph renders inside the node
circle (white on the explored fill, subject color on the hollow
unexplored core) and repeats in breadcrumb, search, subject
filter chips, list view, bottom sheet, relation rows,
recommendations, and history chips, so shape differentiates
nodes beyond color and label. Icons are decorative for TalkBack;
the node label carries name, subject, and state.

## Learning states (honest evidence)

Four states with icon + color (never color alone): no evidence
(gray ○), in progress (blue ◐), consolidating (amber ◑), consolidated
(green ●). No fabricated percentages.

Evidence reuses existing records: concept consolidation (spaced
correct answers), module mastery, graded attempts, lessons, and
flashcard due counts. Direct subtopic evidence can reach
"consolidated"; module/subject fallback can only show a subtopic as
"in progress" and is explicitly labeled as an estimate with its
scope. Opening a lesson creates no state; a single attempt cannot
establish mastery; no evidence means no records, not inability.
Ambiguous catalog↔profile identity attaches no evidence.

## Interaction

Progressive expansion (30 subjects → modules → subtopics → direct
relations), deterministic stable layout, visible-node cap (never all
554), selection highlighting with unrelated nodes dimmed, expandable
bottom sheet with graph visible behind it, relationship detail panel,
pan, manual pinch, zoom buttons, recenter, return to overview,
collapse, short navigation history, offline search with registered
synonyms grouped by subject, combinable filters (subject/state/
relation type/explored), local recommendations in three explained
groups (pending prerequisites, complementary, interdisciplinary;
never blocking), shortcuts to existing lessons and question practice,
list equivalent for accessibility, TalkBack labels/states, ≥48dp
targets at working zoom, reduced-motion support.

## Map redesign (cluster/radial, semantic zoom)

Research basis: Obsidian's local/focus graph (never a global
hairball), Kumu focus/showcase (fade, never remove), Connected
Papers (a few dozen nodes, defined proximity, path highlight),
Roam backlinks (relations also as a list in the sheet). The first
grid/columns map — huge circles with labels breaking mid-word
inside them, most of the viewport empty, edges over node faces,
unexplained count badges, pinch jumping and panning content away —
was replaced:

- **Layout** is deterministic and precomputed, never a live force
  simulation: overview clusters the 30 subjects by knowledge area
  (seeded phyllotaxis + fixed-iteration relaxation); an expanded
  subject sits at the center with modules on an elliptical ring
  and neighbor subjects smaller/faded on an outer ring; an
  expanded module centers with subtopics on the ring and relation
  neighbors outside. Worlds are compact and fit the portrait
  viewport in both dimensions, centered.
- **Nodes are small** (subject r15, module r12, subtopic r10 world
  units) with labels outside, below the circle: 92-unit box, max
  two lines, ellipsis instead of mid-word breaks, counter-scaled
  type so labels stay ~11.5dp on screen. Learning state is a ring
  around the circle, unexplored is hollow, recommended is an
  offset star; aggregated relation count is encoded in edge
  thickness/opacity (no badge). Pressable boxes stay ≥48dp.
- **Edges** trim to both node rims with the arrowhead visible at
  the target rim. Only relevant edges draw: faint aggregated
  subject edges in overview, focus spokes plus direct relations
  when expanded — no neighbor-neighbor clutter.
- **Camera** is Animated values on the native driver. Gesture
  moves update Animated + refs only (zero `setState`/re-render per
  frame); personal view and semantic tier commit on release,
  button, or fit. Pinch is focal-point anchored with incremental
  ratio (no jump), pan is clamped so content is never lost, zoom
  buttons are center-anchored and animated, double-tap zooms or
  resets, recenter/overview fit both dimensions, and selecting or
  searching fits the neighborhood. Canvas drags capture the
  gesture so the page does not scroll; taps under the movement
  threshold still select. Reduced motion makes camera moves
  instant.
- **Semantic zoom** bands (low/mid/high) use hysteresis and a
  label budget (15/25/40 by ring + relation degree; focus and
  direct neighborhood always labeled). Selection highlights the
  direct neighborhood and fades the rest without removing it.
- **Chrome**: breadcrumb Mapa › Matéria › Módulo with back,
  wrapping controls (+ / − / Recentralizar / Visão geral, never
  truncated), legend with bottom padding clear of the floating
  island, partial-coverage note inside the legend, and Ensino
  Fundamental disambiguation (`Português (EF)`) in node labels,
  search, list, sheet, breadcrumb, and filters. Subject palette
  colors are unique per subject.
- **Performance**: memoized `GraphNode`/`GraphEdge` with stable
  id-based callbacks, precomputed name/color/degree maps, narrow
  memo dependencies (never the whole personal state), no blur or
  gradient per node, no new dependency (Expo Go-safe).

## Persistence and `.studyprofile`

Personal state (explored nodes, history, selection, expansion,
filters, view, learning-state snapshot, unresolved references) is
stored as the portable `knowledgeWebState` profile preference —
included in `.studyprofile` export/import with existing compatibility
rules — plus a device-meta fallback. The global knowledge catalog is
never stored in the personal profile. Restoration across catalog
versions applies only safely matched catalog IDs and preserves
incompatible references in `unresolvedNodeIds` instead of discarding
them; new content is never marked as studied.

## Independent knowledge packages

Packages are JSON (`format: "gostudy-knowledge"`) with package and
catalog compatibility versions, relations, and explanations. The
initial package is embedded; updates are user-approved file imports:
stage → full validation → atomic install, previous valid package
retained for rollback. Packages never write personal SQLite tables,
so learning progress is preserved by construction. Obsolete
relations are replaced only through a new validated package; nothing
is auto-repaired pedagogically.

## Known limitations

- Editorial coverage is partial by design (75 relations); expansion
  happens in reviewed batches.
- Evidence is often module/subject granularity; the UI labels scope
  instead of inventing subtopic mastery.
- Pinch/pan are hand-rolled on PanResponder + Animated (Expo
  Go-safe tradeoff; no Gesture Handler/Reanimated dependency
  added), with simple projected inertia instead of native
  velocity tracking.
- Practice shortcut opens the existing question bank for the subject;
  concept-filtered practice does not exist yet.
- Device verification (fluidity, TalkBack traversal, pinch feel)
  requires Gabriel's Galaxy S24+ test via Expo Go.
