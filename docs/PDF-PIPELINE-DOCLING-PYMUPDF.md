# Exam-PDF pipeline — Docling + PyMuPDF (internal tooling, Stage 2)

Implemented 2026-12-24. **Build-time only**: `tools/extract-exam-pdf.py`
turns a local official exam PDF into structured JSON that feeds the
existing gates. Neither library enters the APK/app bundle or
`package.json`; app code never imports this tool.

## Licenses (why this is safe, and the boundary)

- **Docling — MIT**: layout, reading order, table structure, formula
  enrichment, OCR for image-only pages (e.g. the COTIL gabarito PDFs
  noted as image-only in `VESTIBULINHO-EXTRACTION.md`).
- **PyMuPDF — AGPL-3.0**: figure cropping/rendering only. The AGPL
  obligation is confined to this local, undistributed tool. **Never
  ship PyMuPDF (or code derived from it) in the app**; if that ever
  changes, it needs a commercial license or a replacement first.

## How it fits the existing pipeline

```
official PDF (downloaded by hand from the exact banca URL)
  -> tools/extract-exam-pdf.py        (this tool: blocks + candidates)
  -> existing gates, unchanged:
       runtime dedup/quality gates (official copy wins, unofficial
       marked "Não oficial · {fonte}", missing figure/base rejected)
       tools/audit-question-seed.mjs  (formatting audit/quarantine)
       tools/extract-question-figures.py (figure hosting bundle)
  -> seed build (tools/build-question-seed.mjs)
```

Rules enforced here, before the gates even run: input is a **local
file only** (URLs are refused — no downloading, no guessed sources);
provenance is explicit (`--unofficial` requires `--source-name` and
labels every question `Não oficial · {source}`; official is the
default only when the operator asserts it); **answers stay hidden** —
gabarito/"alternativa correta" lines are stripped and counted,
`answerKey` is always `null` and is joined later from the official
gabarito by the existing flow; **exact counts** — pages/blocks/
tables/formulas/figures/questions/rejected (with reasons) are always
reported, and `--expected-questions N` fails the run on mismatch;
incomplete/out-of-order alternatives are rejected, never guessed.

Figure crops (PyMuPDF) are bounded to the figure bbox only — never a
whole page — so alternatives/gabarito cannot leak into a crop. They
are content-addressed (`{sha256}.png`, same convention as
`extract-question-figures.py`), flagged `needsReview: true`, and are
meant to be reviewed/hosted through that existing flow, not shipped
directly. With `--engine docling --crop-figures DIR`, Docling does
layout/text and PyMuPDF still does the cropping (documented
interface between the two).

## Usage

```sh
python3 -m venv .venv-pdf
.venv-pdf/bin/pip install -r tools/requirements-pdf-pipeline.txt  # heavy (Docling ML)
# lightweight, PyMuPDF only:
.venv-pdf/bin/pip install "pymupdf>=1.24"

.venv-pdf/bin/python tools/extract-exam-pdf.py prova.pdf \
  --banca ETEC --year 2025 --source-url <exact official URL> \
  --expected-questions 50 --crop-figures /tmp/figs --out /tmp/etec.json
.venv-pdf/bin/python tools/extract-exam-pdf.py prova.pdf --ocr   # image-only pages
python3 tools/extract-exam-pdf.py --self-test                   # no deps
python3 tools/extract-exam-pdf.py --make-fixture /tmp/fixture.pdf
```

`--engine auto` (default) prefers Docling and falls back to PyMuPDF
with a clear warning; `--engine docling` fails with install
instructions when Docling is absent (exit 2) instead of silently
degrading. Output schema: `gostudy.exam-pdf/v1` — `provenance`,
`counts`, reading-ordered `blocks` (text/heading/table/formula/
figure with page+bbox), `questions` candidates, `rejected` with
reasons, `figureCrops`.

## Verification (2026-12-24, this VM)

- `--self-test`: mocked Docling `export_to_dict()` payload →
  reading-order normalization (text/table/formula/figure), exact
  counts, official/unofficial labelling, answer-leak stripping. OK.
- Synthetic fixture PDF (generated, no real exam content) through
  PyMuPDF in a throwaway venv: 2 questions parsed, gabarito line
  stripped/counted, `--expected-questions 2` passes.
- Docling itself was **not** installed here: it pulls multi-GB ML
  dependencies (torch/models) and this VM's `/tmp` is 512 MB; the
  adapter is verified against the mocked fixture above. First real
  run should be on Gabriel's PC (RTX 5060) against one official
  caderno, comparing counts with the known question total.

## Limits

- Question splitting is a conservative heuristic (numbered header +
  ordered a–e options); two-column cadernos, texto-base attachment
  and subject classification remain the existing runtime/audit
  gates' job — this tool only supplies better-structured input.
- PyMuPDF table detection is best-effort; Docling is the quality
  path for tables/formulas/OCR.
- Crops need human review (`needsReview`) before hosting; vector
  figures drawn with paths (not embedded images) are not detected
  as figure blocks by PyMuPDF — Docling picture detection covers
  those when available.
