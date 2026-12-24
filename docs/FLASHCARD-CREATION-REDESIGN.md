# Flashcard Creation Redesign — 2026-12-22

Gabriel: "vamos melhorar a criação dos flashcards ela está muito
complexa, assim como as questões estavam". Same combined pattern
as the question bank (`docs/QUESTION-BANK-REDESIGN.md`), centered
on what the student is studying. Sketch:
`workspace/imagine_media/flashcard-creation-redesign.webp`.

## Audit of the old flow

`flashcards-section.tsx` (790 lines): creation was a form below
the match game and FSRS settings — subject chips (every subject),
topic chips (every topic), front, back, save: 4+ decisions and
50–150 chips before typing anything, even though the app already
knew the current module. Every listed card carried a tag editor
plus Edit/Delete at full prominence; the tag filter card was
always expanded. Automatic creation (errors preset, summary
flashcards) lived on other screens, duplicated and undiscoverable
from the flashcards section itself.

## New layout (top → bottom)

1. **Review first** (unchanged): due CTA / session, expanded
   centered card preserved.
2. **Hero "O que você está estudando"**: continue-watching
   subject · module, current lesson, cards-in-module badge,
   **Criar flashcards** = 1 tap automatic from the module
   (keyless chain, validated, deduped, saved, no preview).
3. **Presets 1 tap**: Do meu módulo · Dos meus erros (live error
   count, disabled at zero) · Da aula atual (lesson summary tool,
   flashcards save themselves; only when a lesson is current).
4. **Captura rápida**: paste text ("frente :: verso" lines save
   locally instantly, offline; prose goes to the keyless chain)
   or photo/gallery (vision extracts, chain creates cards, image
   never stored; vision failure offers the paste fallback).
5. **Cartão manual mínimo**: front, back, save. Subject/topic
   inferred from study context (caption says where it goes);
   subject/topic chips, cloze `==termo==` hint and image-link
   hint behind one **Mais opções** disclosure. Cloze front with
   empty back saves with the cloze answers as back.
6. **Seus cartões**: tag filter behind a disclosure row; per-card
   tags/edit/delete behind **Mais opções** overflow; backs hidden
   until explicit reveal (unchanged). Match game + FSRS demoted
   below the list.

Logic: `apps/mobile/src/practice/flashcard-creation-logic.ts`
(+9 tests: context, presets, target inference, quick-capture
parse, cloze marks); service
`flashcard-creation-service.ts`; i18n `cardCreate` namespace
pt-BR/en-US parity (35 keys).

## Metrics

| | Before | After |
|---|---|---|
| Create from current module | scroll past match/FSRS + pick subject + topic + type front/back + save | **1 tap, 0 decisions** (hero/preset) |
| Manual card decisions | subject + topic + front + back (4+) | **front + back (2)**, target inferred |
| Paste list → cards | not possible | **1 tap, local/offline** |
| Photo → cards | other screen, question bank | **1 tap here** |
| Per-card management | tag editor + edit + delete always | behind overflow |

Verified: typecheck 8/8, lint 8/8, 1007 tests + 1 skipped
(998 + 9 new), expo config goStudy/`app.gostudy`/SDK 58, expo
export Android OK (Hermes 7.5 MB), secret scan clean. Not yet
verified on device (S24+ checklist in delivery report).
