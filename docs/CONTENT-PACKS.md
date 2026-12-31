# Content packs — new questions without a new APK

Gabriel, 2026-12-27: adding questions/exams to the bank must not
require a new app version each time.

## How it works

- The embedded seed (27,627 questions) always ships in the APK
  and works fully offline. Content packs are **delta** additions
  hosted in this public repository under `content/`, next to the
  hosted figures. No server, no account, no cost.
- `content/manifest.json` lists every pack with SHA-256 + size
  of each file, row counts, tombstones and the bank total after
  applying all packs.
- On app open/foreground, **Wi-Fi/Ethernet only** and respecting
  the data-saver toggle, the app fetches the manifest (throttled
  to 6h). A newer version downloads only the missing packs,
  verifies hashes and that every declared row decodes through
  the seed gates, then activates by swapping a pointer file.
  Any failure keeps the embedded/previous bank, silently.
- Manual check: Praticar → Offline (or Settings) → Banco de
  questões → "Verificar atualizações" (explicit tap may use
  mobile data).
- Merged surfaces: question bank + Praticar fill (candidates),
  Provas anteriores catalog + booklet decode (delta index,
  pack chunk), Praticar setup counts (delta buckets).
  Tombstones remove/replace embedded rows everywhere.
- Board format metadata rides inside the pack
  (`packs/<version>/boards.json`, hash-pinned in the manifest):
  per board/edition expected slots, official duration, first
  number, complete-board order and license attribution. The
  catalog prefers pack metadata and falls back to the code
  registry (`knownFormat`) for embedded boards, so a new board
  arrives whole — completeness seal + official timer — with no
  APK code branch. Completeness is still proven from slots
  present; metadata only declares what "complete" means.
  Older apps ignore the unknown `boards` descriptor field and
  never download the file (0.4 activates pack v1 with questions
  playable, format unknown).
- Figures keep the existing path: push figures first, download
  on demand with permanent cache.

## Publishing a new board (no build, no release)

1. Complete the board as today (official booklet + gabarito,
   emphasis, figures, subject per question) and produce seed
   tuple rows, one JSON array per line (same tuple format as
   `apps/mobile/src/practice/question-seed/chunk-*.ts`).
2. Push new figures first (separate authorization, as always).
3. Generate the pack:

   ```sh
   node tools/build-content-pack.mjs --rows rows.jsonl --boards boards.json
   # corrections/removals of shipped rows:
   node tools/build-content-pack.mjs --rows fixed.jsonl --tombstones ids.txt
   # rebuild a not-yet-published pack in place:
   node tools/build-content-pack.mjs --rows rows.jsonl --boards boards.json --version N --replace
   ```

   The tool validates rows, dedupes against embedded + prior
   packs (same externalId only as tombstone replacement),
   writes `content/packs/<version>/` (chunk, past-exam index,
   counts, boards) and updates the manifest with pinned hashes.
   Board metadata is validated against the pack rows (board
   present, no booklet group overflowing its expected slots).
4. Run the gates: past-exams gate, content-pack tests,
   typecheck, and the hosted-figure gate (offline; every hosted
   figure ref in the seed, the latest pack and the latest
   `tools/*/rows-v<N>.jsonl` must resolve to a b64 copy in the
   hosting mirror or an embedded asset):

   ```sh
   node tools/hosted-figure-gate.mjs
   ```

   Gabriel tests in Expo Go / installed app.
5. Push `content/` (explicit authorization). Installed apps
   pick the pack up on Wi-Fi; the bank total in the Offline
   card grows. No APK, no release.

## App update prompt (non-blocking)

The same check pass looks at recent GitHub releases at most
once a day (prereleases included; `/releases/latest` would miss
them). A newer release shows a dismissible card in the Offline
section linking to the release page. It never blocks studying,
never forces an update, and dismissal is per version. Release
tags are marketing versions (`v0.4`); app.json `1.4.0` maps
to release `0.4`.

## Limits

- The updater itself ships in an APK: apps older than the first
  build containing it cannot receive packs. After that, content
  is decoupled from code.
- A tuple-format/schema change still needs an APK; the manifest
  declares `schemaVersion` + `minAppVersion`, and older apps
  ignore packs they cannot read instead of breaking.
- Trust root is GitHub TLS + manifest SHA-256 pins; only
  Gabriel can push. Manifest signing can come later.
- Pack caps: 20k rows / 24 MB per manifest, 8 MB per file —
  a board, not the whole bank. Consolidation into a fresh
  embedded seed still happens naturally at APK milestones.
