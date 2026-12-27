# Question formatting fidelity (bold, italic, underline, ...)

Gabriel, 2026-12-26: before any 0.3.1 push/build, questions must
carry the booklet's own emphasis — bold, italic, etc. — so they are
100% faithful to the printed exam.

## What shipped (local, no push/build)

- **Renderer** (`apps/mobile/src/services/rich-text-logic.ts` +
  `apps/mobile/src/components/rich-text.tsx`): inline emphasis is
  parsed and rendered everywhere `RichText` is used (stem, support
  text, alternatives, flashcards, previews): `**bold**`, `__bold__`,
  `*italic*`, `_italic_`, `***both***`, `<b>/<strong>`, `<i>/<em>`,
  `<u>` underline, `~~strike~~`, `` `code` ``, nested
  (`**_uma_**`), combined with school math inside the same run.
  Labels/TTS/search go through `richTextPlain`, which now strips the
  markers without touching words.
- **False-positive guards**: multiplication (`0,5*m*(2GM/R)`,
  `2 * 3 * 4`), fill-in blanks (`_____`), system labels (`(**)`),
  footnote markers (`distopia**.`, `**tolo **`), C pointers
  (`**r ... **r` across lines) and snake_case stay literal. A wrong
  italic is as unfaithful as a lost one.
- **No raw-marker leaks**: TTS/read-aloud titles, first-win options,
  flashcard delete alert, listen-queue cloze answers and note titles
  all go through `richTextPlain`; search normalization drops HTML
  tags instead of tokenizing them (`<u>eles</u>` no longer indexes
  a spurious "u"); Anki txt/.apkg export converts emphasis to real
  `<b>/<i>/<u>` HTML and Anki import converts it back to markdown.
- **Extractor** (`tools/extract-exam-pdf.py`, PyMuPDF path): span
  font name + flags (bold bit 16, italic bit 2) are preserved as
  markdown per line, adjacent same-style spans merged, literal `*`
  escaped. The Docling path drops emphasis and now warns; use
  `--engine pymupdf` for fidelity. Underline is a drawn line, not a
  font trait: neither path recovers it, `<u>` stays editorial.

## Seed audit (exact, 2026-12-26; 16,712 questions)

Formatting was mostly flattened by historical extraction:

| Marker | Questions | Genuine |
| --- | ---: | ---: |
| `**bold**` pairs | 64 (220 occurrences) | 59 q / 214 occ |
| `<u>underline</u>` | 8 | 8 q (2 base texts repeated) |
| `*italic*` pairs | 25 | 0 identifiable (math/code/footnotes) |
| `_italic_` pairs | 3 | 2 q / 6 occ |
| `<i>/<b>/<em>/<strong>` | 0 | — |

Genuine bold lives almost only in the recent ETEC extraction
(48 of 59 questions); MMMLU has one (`**não**`), OAB/POSCOMP none.
223 questions reference emphasis in their own text (negrito,
sublinhado, grifado, itálico, destacado...); only 32 carry any
marker — **191 reference formatting that is not encoded** (proxy:
some "destacado" may point at figures/tables). Italic that the
prompt never mentions (book titles, foreign words) is uncountable
from plain text; true loss is larger.

ETEC staging (1,240 questions) is spotty per edition: 50 questions
carry bold, but 11 of 25 editions have zero bold pairs — extraction
loss, not booklets without bold.

## ETEC recovery applied (2026-12-26, Gabriel: "Recupera formatação ETEC")

`tools/recover-etec-formatting-2026-12-26.py` aligned the staging
text of all 25 complete ETEC editions (1,240 questions) token by
token against the official booklet PDFs (span fonts/flags for
bold/italic; drawn-line endpoint alignment for underline) and
transferred style only — plain text is byte-identical per field,
asserted. Exact result
(`tools/etec-formatting-2026-12-26-report.json`):

- 232,161 / 236,639 staging tokens matched (98.1%).
- **589 / 1,240 questions now carry booklet emphasis** (before:
  ~54 with bold): 478 with bold (1,133 runs), 262 with italic
  (446 runs), 33 with underline (99 runs).
- 588 seed rows reformatted, all in chunk 8; 741 prompt/option
  fields changed; seed counts regenerated (16,709 countable).
- Of 27 ETEC questions that reference emphasis in their own text,
  26 now carry the marker; the exception (2015/2 q19) points at a
  figure highlight, not text.
- Independent QA against the PDFs caught and fixed: fraction bars
  and segment-notation boxes posing as underline, figure point
  labels styling one-letter options, answer-sheet bold numbers,
  two-column pages interleaving (2018-1 q49/50 excerpt bold), and
  era italic fonts (`MyriadPro-It`, `Korinna KursivBol`, ...) —
  the extractor's `span_emphasis` learned those too.

Known residual loss: diagram/table layouts whose reading order
differs from the staging transcription can still miss a header
(e.g. 2018-1 q45 "Mesóclise"/"Próclise" diagram headers), and
~1.9% of tokens did not align (figure text, editorial
corrections). No emphasis was invented: unmatched tokens stay
plain.

## Honest limit / next step

Other boards remain flattened: expanded boards are ~8,400 official
rows over hundreds of source URLs. Recovering them means the same
align-and-transfer per board from official PDFs, authorized board
by board. MMMLU/OAB/POSCOMP have essentially no original emphasis
to recover. Everything extracted from now on through the PyMuPDF
path keeps emphasis at the source.

## ENEM emphasis (2026-12-26, local only)

ENEM blue booklets 2009-2026 were re-extracted from official INEP
PDFs with span font/flags and drawn-line underline detection.
Exact local audit of the 3,325 printed ENEM rows: **1,790 rows**
carry detected emphasis — 1,223 with bold, 737 with italic and 382
with underline (a row can carry more than one). This is detected
booklet emphasis, not a claim that every printed run survived:
2021's broken text layer required glyph/dataset repair (plain text
prioritized, some emphasis lost), and figure/table text lives in
the WebP crops. No emphasis was invented. Figures render only
after Gabriel authorizes pushing the referenced ENEM figure files;
no push/build is authorized by this document.

## FUVEST emphasis (2026-12-26, local only)

FUVEST 1ª fase 2005-2027 was re-extracted from official PDFs
with span font/flags and drawn-line underline detection. Exact
local audit of the 2,080 rows: **1,149 rows** carry detected
emphasis — 624 with bold, 829 with italic and 217 with
underline (a row can carry more than one), up from 8/628 rows
with detectable marking in the partial bank. Detected emphasis
is not a claim that every printed run survived: 2006's opaque
Type3 fonts carry no bold/italic metadata, 2021's garbled text
layer required Portuguese OCR (emphasis unrecoverable), and
figure/table text lives in the WebP crops. No emphasis was
invented. Figures render only after Gabriel authorizes pushing
the referenced FUVEST figure files; no push/build is authorized
by this document.

## COTUCA emphasis (2026-12-26, local only)

COTUCA objective booklets 2009-2020, 2022, 2023/2024/2025/2027
were re-extracted from official PDFs with span font/flags and
drawn-line underline detection. Exact local audit of the 600
rows: **318 rows** carry detected emphasis — 159 with bold, 232
with italic and 133 with underline (a row can carry more than
one). Detected emphasis is not a claim that every printed run
survived: equation fragments with private-use glyphs ship as
labeled figure crops of the official page, and figure/table
text lives in the WebP crops. No emphasis was invented.
Figures render only after Gabriel authorizes pushing the
referenced COTUCA figure files; no push/build is authorized by
this document.

## UNICAMP emphasis (2026-12-26, local only)

UNICAMP 1ª fase 2011-2027 plus Vestibular Indígena 2019-2026
were re-extracted from official COMVEST PDFs with span
font/flags and drawn-line underline detection. Exact local
audit of the 1,708 rows: **931 rows** carry detected emphasis
— 393 with bold, 671 with italic and 126 with underline (a row
can carry more than one). Detected emphasis is not a claim
that every printed run survived: equation fragments with
private-use glyphs ship as labeled figure crops of the
official page, and figure/table text lives in the WebP crops.
No emphasis was invented. Figures render only after Gabriel
authorizes pushing the referenced UNICAMP figure files; no
push/build is authorized by this document.

## COTIL emphasis (2026-12-26, local only)

COTIL objective booklets 2016-2019, 2023, 2024-2026 were
re-extracted from official COTIL PDFs with span font/flags and
drawn-line underline detection. Exact local audit of the 384
rows: **182 rows** carry detected emphasis — 129 with bold, 65
with italic and 96 with underline (a row can carry more than
one). Detected emphasis is not a claim that every printed run
survived: equation fragments with private-use glyphs ship as
labeled figure crops of the official page (21 graphic
alternatives), and figure/table text lives in the WebP crops.
No emphasis was invented. Figures render only after Gabriel
authorizes pushing the referenced COTIL figure files; no
push/build is authorized by this document.

## EsPCEx emphasis (2026-12-26, local only)

EsPCEx booklets 2005-2026 were re-extracted from official
PDFs with span font/flags and drawn-line underline detection,
except 2023/2024, which are scanned image-only in every
source obtained and entered via OCR with no emphasis
recovered or invented. Exact local audit of the 2,117 rows:
**898 rows** carry detected emphasis — 566 with bold, 198
with italic and 431 with underline (a row can carry more
than one). Detected emphasis is not a claim that every
printed run survived: equation fragments ship as labeled
figure crops of the official page (598 graphic alternatives),
and figure/table text lives in the WebP crops. No emphasis
was invented. Figures render only after Gabriel authorizes
pushing the referenced EsPCEx figure files; no push/build is
authorized by this document.

## UPE emphasis (2026-12-26, local only)

UPE SSA1/SSA2/SSA3 booklets, processo 2013-2027, were
re-extracted from official PDFs with span font/flags and
drawn-line underline detection, except the image-only scans
2025 SSA3 dia 1 and 2026 SSA2 dia 2 (and the image pages of
2025 SSA2 dia 2), which entered via OCR with most accents and
all emphasis unrecoverable and not invented. The retry of the
4 partial catalog entries (Gabriel, 2026-12-26) recovered the
missing slots of those two scans and repaired their
contaminated neighbours by visual transcription of the
rendered official pages, with real accents and emphasis
(36 rows), integrated 7 text-complete 2022 SSA2 dia 2
slots from the official UPE mirror text, and completed
that booklet 46/46 from the complete copy Gabriel supplied
(Q1-30 re-extracted clean, 9 figure crops). Exact local
audit of the 4,493 rows: **3,391 rows** carry detected
emphasis — 3,024 with bold, 1,284 with italic and 606 with
underline
(a row can carry more than one). Detected emphasis is not a
claim that every printed run survived: equation fragments
ship as labeled figure crops of the official page, and
figure/table text lives in the WebP crops. No emphasis was
invented. Figures render only after Gabriel authorizes
pushing the referenced UPE figure files; no push/build is
authorized by this document.
