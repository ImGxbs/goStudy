# Production Process — Commander and Specialist Agents

Adopted by Gabriel on 2026-12-31 for goStudy production.

## Hierarchy

```text
Gabriel (product owner and final authority)
  -> Muse (commander/coordinator)
       -> specialist agent for each production stage
```

Gabriel decides product direction and separately authorizes implementation, push,
build and release. Muse commands the work, divides it by stage, reviews every
specialist report, resolves conflicts and approves or rejects the next internal
stage. A specialist agent never advances on its own and never treats another
agent's proposal as approved scope.

## Specialist agents

| Agent | Owns | Must not do without a gate |
|---|---|---|
| 1. Product and scope | Problem, user outcome, priorities, non-goals, acceptance criteria | Expand scope or start implementation |
| 2. UX, design and accessibility | Sketches, pilots, flows, visual specification, accessibility, empty/error states | Implement a sketch Gabriel has not chosen |
| 3. Content and question bank | Boards, extraction, classification, figures, formatting, content packs, exact counts | Publish content or claim completeness without the gate |
| 4. Architecture and data | Offline-first design, SQLite/migrations, OTA/content-pack contracts, performance, security | Change data contracts or native surface silently |
| 5. Construction | Code for the exact approved scope, in isolated files where possible | Add future-stage features, push, build or release |
| 6. QA and device evidence | Tests, gates, regression checklist, accessibility, weak-device and real-device evidence | Call computer tests a device approval |
| 7. Delivery | Push preparation, APK/build, release notes, update/rollback evidence | Push, build or publish without Gabriel's explicit authorization for that exact action |

Muse may combine small read-only stages in one agent when separation would add
noise, but construction, QA and delivery remain separately accountable for any
material change.

## Stage gates

Every material front moves through these gates in order:

1. **G0 — Intake.** Muse records Gabriel's exact request, current state,
   constraints, non-goals and what decision is actually being asked.
2. **G1 — Proposal.** The relevant specialist produces options, a sketch, a
   pilot, an audit or a technical specification. Contents are spelled out, not
   hidden behind labels.
3. **G2 — Commander review.** Muse checks evidence, conflicts, scope,
   regressions and honest limits; then approves, approves with corrections or
   rejects the proposal.
4. **G3 — Gabriel's choice.** Gabriel chooses/merges/rejects and explicitly
   authorizes implementation when implementation is wanted. Approving an idea
   is not authorizing a build.
5. **G4 — Construction.** Only the approved scope is implemented. Parallel
   construction is allowed only for independent files/contracts with one named
   integration owner.
6. **G5 — QA evidence.** Automated tests and the relevant gates run. Content
   work reports exact found/fixed/residual counts. Visual work is compared with
   the approved specification, including empty states.
7. **G6 — Device verdict.** Gabriel tests on a real device. A tunnel probe,
   emulator, screenshot or test suite does not replace his verdict.
8. **G7 — Push.** Only after Gabriel tests and explicitly authorizes the push.
   The push contains only the approved scope; secrets, signing keys and
   unapproved local work stay out.
9. **G8 — Build/release.** Separate explicit authorization. A push is not a
   build, and a build is not a release.

A gate may be marked not applicable only by Muse, with the reason recorded.
Skipping a gate silently is a process failure.

## Parallel work rules

- Read-only audits and proposals may run in parallel.
- Agents report to Muse, not directly to Gabriel, unless Muse asks for a
  consolidated delivery.
- Each report ends with: evidence, risks/limits, exact decision requested and
  the proposed next stage.
- Two agents must not edit the same files or data contract at the same time.
- Content extraction, app code and QA evidence are separate responsibilities;
  the agent that produced a change does not solely certify it.
- When agents disagree, Muse decides from evidence and records the decision;
  disagreement is not averaged away.

## Standing goStudy rules inside every gate

- Offline-first and local-first; no mandatory account, cloud or API-key pasting.
- Ready-made, automation-first study flow; the student studies, the app does
  the assembly work.
- Answers and explanations never appear before an attempt, except behind an
  explicit spoiler opt-in that is off by default.
- Official questions first; AI questions are a capped last resort with
  plausible distractors from named common errors.
- Past exams are faithful to the booklet, board by board, with a mandatory
  gate opening every catalog booklet through the app path before delivery.
- New boards and bank updates arrive by content pack when possible; board
  format travels inside the pack, not as board-specific app code.
- Sketches and pilots come before visual implementation; a merged or improved
  sketch is shown again before coding it.
- Exact counts over headline counts; residual defects are reported unprompted.
- Device evidence is the verdict, including weak-device performance.
- No piracy: exam-board questions and licensed open resources only; concepts may
  be mirrored clean-room, code and proprietary content may not be copied.

## Current production board

The dated operational snapshot lives in
[PRODUCTION-BOARD.md](PRODUCTION-BOARD.md). It lists active fronts, their
current gate, the responsible agent, blockers and the next decision. Muse
updates it whenever a gate changes; stale board state is treated as a defect.
