#!/usr/bin/env python3
"""Internal build-time exam-PDF -> structured JSON pipeline (Stage 2).

Docling (MIT) for layout / reading order / tables / formulas / OCR and
PyMuPDF (AGPL-3.0) for figure cropping. INTERNAL TOOLING ONLY: neither
library is, or may become, part of the goStudy APK / app bundle, and
this script is never imported by app code. PyMuPDF's AGPL terms are
therefore confined to this local build-time tool; do not ship it.

This tool never downloads anything: the input must be a local PDF the
operator already obtained from the official banca archive (exact URL
recorded via --source-url for provenance). It never writes the seed,
never publishes, and never invents content:

* official questions first -- provenance is explicit; unofficial input
  requires --source-name and is labelled "Não oficial · {source}"
  everywhere in the output (Gabriel's rule);
* answers stay hidden -- gabarito / "alternativa correta" material is
  stripped and counted, never emitted; `answerKey` is always null and
  must be joined later, from the official gabarito, by the existing
  gates (audit-question-seed.mjs / runtime dedup + quality gates);
* exact counts -- every block/question/rejection is counted with a
  reason; incomplete questions are rejected, not repaired by guessing;
* figure crops are bounded to the figure bbox only (never a whole
  page), so alternatives/gabarito cannot leak into a crop; crops are
  content-addressed and flagged needsReview for the existing
  extract-question-figures.py hosting flow.

Usage:
  python3 tools/extract-exam-pdf.py prova.pdf --banca ETEC --year 2025 \
      --source-url https://official.example/prova.pdf \
      --out /tmp/etec-2025.json --crop-figures /tmp/figs
  python3 tools/extract-exam-pdf.py --make-fixture /tmp/fixture.pdf
  python3 tools/extract-exam-pdf.py --self-test   # no deps needed

Install (build machine only, in a venv -- never in the app):
  pip install -r tools/requirements-pdf-pipeline.txt
Docling is heavy (ML models); --engine pymupdf works without it, and
--engine auto falls back to PyMuPDF with a clear warning.
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

SCHEMA = "gostudy.exam-pdf/v1"

ANSWER_LEAK = re.compile(
    r"(alternativa\s+correta|resposta\s+correta|gabarito)\s*[:=]?\s*[a-e]?\b",
    re.I,
)
QUESTION_HEADER = re.compile(
    r"^\s*(?:quest[aã]o\s*)?\(?0*(\d{1,3})\)?\s*[-–—.:)]\s+(?=\S)", re.I
)
OPTION_LINE = re.compile(r"^\s*\(?([a-eA-E])(?:\)|[-–—.:])\s+(.*\S)\s*$")


class MissingDependency(Exception):
    def __init__(self, name, hint):
        super().__init__(f"{name} is not installed. {hint}")
        self.name = name


def provenance(official: bool, source_name, banca, year, source_url):
    if not official and not source_name:
        raise ValueError(
            "unofficial input requires --source-name so it can be marked "
            "'Não oficial · {source}' everywhere"
        )
    return {
        "official": bool(official),
        "label": "Oficial" if official else f"Não oficial · {source_name}",
        "sourceName": None if official else source_name,
        "banca": banca,
        "year": year,
        "sourceUrl": source_url,
    }


def strip_answer_leaks(text: str):
    """Remove gabarito/answer lines; return (clean, removed_count)."""
    kept, removed = [], 0
    for line in text.splitlines():
        if ANSWER_LEAK.search(line):
            removed += 1
        else:
            kept.append(line)
    return "\n".join(kept).strip(), removed


def parse_questions(blocks):
    """Heuristic split of ordered text blocks into question candidates.

    Conservative: a candidate needs a numbered header and >=2 options
    (a..e in order, no duplicates); anything else is rejected with an
    exact reason for the existing audit/runtime gates to judge. The
    answer key is never parsed here.
    """
    questions, rejected = [], []
    current = None

    def flush():
        if current is None:
            return
        opts = current["options"]
        letters = [o["letter"] for o in opts]
        if len(opts) < 2:
            rejected.append({"number": current["number"],
                             "reason": "alternatives-incomplete",
                             "optionsFound": len(opts)})
        elif letters != [chr(ord("a") + i) for i in range(len(letters))]:
            rejected.append({"number": current["number"],
                             "reason": "alternatives-out-of-order",
                             "optionsFound": len(opts)})
        elif not current["prompt"].strip():
            rejected.append({"number": current["number"],
                             "reason": "empty-prompt", "optionsFound": len(opts)})
        else:
            questions.append(current)

    for block in blocks:
        if block["type"] not in ("text", "heading"):
            if current is not None:
                current["attachments"].append(block["id"])
            continue
        for line in block["text"].splitlines():
            header = QUESTION_HEADER.match(line)
            option = OPTION_LINE.match(line)
            if header and (current is None or int(header.group(1)) != current["number"]):
                flush()
                current = {
                    "number": int(header.group(1)),
                    "prompt": line[header.end():].strip(),
                    "options": [],
                    "attachments": [],
                    "page": block["page"],
                    "answerKey": None,  # joined later from official gabarito
                }
            elif option and current is not None:
                current["options"].append(
                    {"letter": option.group(1).lower(), "text": option.group(2).strip()}
                )
            elif current is not None and line.strip():
                if current["options"]:
                    current["options"][-1]["text"] += " " + line.strip()
                else:
                    current["prompt"] += ("\n" if current["prompt"] else "") + line.strip()
    flush()
    return questions, rejected


def build_document(blocks, prov, engine, page_count, leaks_removed):
    questions, rejected = parse_questions(blocks)
    for q in questions:
        q["provenanceLabel"] = prov["label"]
        q["official"] = prov["official"]
    counts = {
        "pages": page_count,
        "blocks": len(blocks),
        "textBlocks": sum(b["type"] in ("text", "heading") for b in blocks),
        "tables": sum(b["type"] == "table" for b in blocks),
        "formulas": sum(b["type"] == "formula" for b in blocks),
        "figures": sum(b["type"] == "figure" for b in blocks),
        "questions": len(questions),
        "rejected": len(rejected),
        "answerLeakLinesRemoved": leaks_removed,
    }
    return {
        "schema": SCHEMA,
        "engine": engine,
        "provenance": prov,
        "counts": counts,
        "blocks": blocks,          # reading order preserved
        "questions": questions,    # candidates for existing gates
        "rejected": rejected,
    }


# ------------------------------------------------------------------ Docling
def normalize_docling_dict(data: dict):
    """Map a DoclingDocument.export_to_dict() payload to our blocks.

    Pure function (unit-tested with a mocked fixture) so the adapter is
    verifiable without installing Docling's ML stack.
    """
    blocks, leaks = [], 0
    items = []
    for key in ("texts", "tables", "pictures"):
        for item in data.get(key) or []:
            items.append((key, item))
    # Docling dicts carry reading order via body children when present;
    # otherwise keep texts->tables->pictures grouped order as given.
    order = {}
    body = (data.get("body") or {}).get("children") or []
    for i, child in enumerate(body):
        ref = child.get("$ref") or child.get("cref") or ""
        order[ref] = i
    if order:
        items = [pair for _, pair in sorted(
            enumerate(items),
            key=lambda p: order.get(p[1][1].get("self_ref") or "",
                                    len(order) + p[0]))]
    for key, item in items:
        label = str(item.get("label") or "").lower()
        prov = (item.get("prov") or [{}])[0]
        bbox = prov.get("bbox") or {}
        text = item.get("text") or ""
        if key == "tables":
            rows = ((item.get("data") or {}).get("grid") or [])
            text = "\n".join(
                " | ".join(str(c.get("text", "")) for c in row) for row in rows
            ) or text
            btype = "table"
        elif key == "pictures" or label in ("picture", "figure"):
            btype, text = "figure", text
        elif label in ("formula", "equation"):
            btype = "formula"
            text = item.get("orig") or text  # LaTeX when Docling provides it
        elif label in ("title", "section_header", "heading"):
            btype = "heading"
        else:
            btype = "text"
        text, removed = strip_answer_leaks(text)
        leaks += removed
        if btype in ("text", "heading", "table", "formula") and not text:
            continue
        blocks.append({
            "id": f"b{len(blocks)}", "type": btype,
            "page": prov.get("page_no"), "text": text,
            "bbox": [bbox.get(k) for k in ("l", "t", "r", "b")]
                    if bbox else None,
        })
    pages = data.get("pages") or {}
    return blocks, (len(pages) if isinstance(pages, (dict, list)) else 0), leaks


def extract_docling(pdf: Path, ocr: bool):
    try:
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import PdfPipelineOptions
        from docling.document_converter import DocumentConverter, PdfFormatOption
    except ImportError as exc:
        raise MissingDependency(
            "docling",
            "Install build-time only: pip install -r "
            "tools/requirements-pdf-pipeline.txt (heavy: ML models), "
            "or use --engine pymupdf.",
        ) from exc
    options = PdfPipelineOptions()
    options.do_ocr = ocr
    options.do_table_structure = True
    options.do_formula_enrichment = True
    converter = DocumentConverter(format_options={
        InputFormat.PDF: PdfFormatOption(pipeline_options=options)})
    result = converter.convert(str(pdf))
    return normalize_docling_dict(result.document.export_to_dict())


# ------------------------------------------------------------------ PyMuPDF
def _reading_order(blocks):
    """Two-column aware order: left column top->bottom, then right."""
    if not blocks:
        return blocks
    mid = (min(b["bbox"][0] for b in blocks) + max(b["bbox"][2] for b in blocks)) / 2
    def column(b):
        return 0 if (b["bbox"][0] + b["bbox"][2]) / 2 < mid else 1
    # Single-column pages: column split would scramble; detect by width.
    wide = sum((b["bbox"][2] - b["bbox"][0]) > (mid) for b in blocks)
    if wide >= len(blocks) / 2:
        return sorted(blocks, key=lambda b: (round(b["bbox"][1] / 4), b["bbox"][0]))
    return sorted(blocks, key=lambda b: (column(b), b["bbox"][1], b["bbox"][0]))


def extract_pymupdf(pdf: Path, crop_dir=None, dpi=220):
    try:
        import pymupdf
    except ImportError as exc:
        raise MissingDependency(
            "pymupdf",
            "Install build-time only (AGPL, never shipped): "
            "pip install -r tools/requirements-pdf-pipeline.txt",
        ) from exc
    doc = pymupdf.open(pdf)
    blocks, leaks, crops = [], 0, []
    if crop_dir:
        Path(crop_dir).mkdir(parents=True, exist_ok=True)
    for page_no, page in enumerate(doc, start=1):
        page_blocks = []
        for raw in page.get_text("dict")["blocks"]:
            if raw.get("type") == 1:  # embedded image -> figure block
                page_blocks.append({"type": "figure", "page": page_no,
                                    "text": "", "bbox": list(raw["bbox"])})
                continue
            text = "\n".join(
                "".join(span["text"] for span in line["spans"])
                for line in raw.get("lines", []))
            text, removed = strip_answer_leaks(text)
            leaks += removed
            if text.strip():
                page_blocks.append({"type": "text", "page": page_no,
                                    "text": text, "bbox": list(raw["bbox"])})
        try:
            import pymupdf.layout  # noqa: F401  (find_tables needs it)
            tables = page.find_tables().tables
        except Exception:
            tables = []  # tables best-effort; Docling is the quality path
        try:
            for table in tables:
                rows = table.extract()
                text = "\n".join(" | ".join(c or "" for c in row) for row in rows)
                text, removed = strip_answer_leaks(text)
                leaks += removed
                if text.strip():
                    page_blocks.append({"type": "table", "page": page_no,
                                        "text": text, "bbox": list(table.bbox)})
        except Exception:
            pass  # tables are best-effort; text blocks already captured
        for block in _reading_order(page_blocks):
            block["id"] = f"b{len(blocks)}"
            blocks.append(block)
            if block["type"] == "figure" and crop_dir:
                # Crop ONLY the figure bbox: alternatives/gabarito outside
                # it cannot leak in. Content-addressed like the existing
                # extract-question-figures.py hosting bundle.
                pix = page.get_pixmap(clip=pymupdf.Rect(block["bbox"]),
                                      dpi=dpi)
                png = pix.tobytes("png")
                sha = hashlib.sha256(png).hexdigest()
                path = Path(crop_dir) / f"{sha}.png"
                path.write_bytes(png)
                block["crop"] = {"sha256": sha, "file": path.name,
                                 "width": pix.width, "height": pix.height,
                                 "needsReview": True}
                crops.append(block["crop"])
    return blocks, len(doc), leaks, crops


# ------------------------------------------------------------------ fixture
def make_fixture(path: Path):
    """Tiny synthetic exam PDF (no deps, no real exam content)."""
    lines = [
        "Questao 1 - Quanto e 2 + 2?",
        "a) 3", "b) 4", "c) 5", "d) 6",
        "Questao 2 - Qual e a capital do Brasil?",
        "a) Sao Paulo", "b) Brasilia", "c) Rio de Janeiro", "d) Salvador",
        "Gabarito: 1-b 2-b",
    ]
    content = ["BT /F1 12 Tf 56 760 Td 16 TL"]
    for line in lines:
        esc = line.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")
        content.append(f"({esc}) Tj T*")
    # A filled rectangle as a stand-in figure region.
    content.append("ET 0.2 0.4 0.8 rg 56 560 180 60 re f")
    stream = "\n".join(content).encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, obj)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += (b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n"
            % (len(objects) + 1, xref))
    path.write_bytes(bytes(out))
    return path


def self_test() -> int:
    prov = provenance(False, "Fixture", "TEST", 2026, None)
    assert prov["label"] == "Não oficial · Fixture"
    try:
        provenance(False, None, "X", 2026, None)
        raise AssertionError("unofficial without source must fail")
    except ValueError:
        pass
    mocked = {
        "pages": {"1": {}},
        "body": {"children": [{"$ref": "#/texts/0"}, {"$ref": "#/tables/0"},
                              {"$ref": "#/texts/1"}, {"$ref": "#/pictures/0"}]},
        "texts": [
            {"self_ref": "#/texts/0", "label": "text",
             "text": "Questão 1 - Quanto é 2 + 2?\na) 3\nb) 4\nc) 5\nd) 6",
             "prov": [{"page_no": 1, "bbox": {"l": 1, "t": 2, "r": 3, "b": 4}}]},
            {"self_ref": "#/texts/1", "label": "formula", "text": "x^2",
             "orig": "x^{2}", "prov": [{"page_no": 1}]},
        ],
        "tables": [{"self_ref": "#/tables/0", "label": "table",
                    "data": {"grid": [[{"text": "Ano"}, {"text": "Valor"}],
                                      [{"text": "2025"}, {"text": "10"}]]},
                    "prov": [{"page_no": 1}]}],
        "pictures": [{"self_ref": "#/pictures/0", "label": "picture",
                      "text": "", "prov": [{"page_no": 1}]}],
    }
    blocks, pages, leaks = normalize_docling_dict(mocked)
    assert [b["type"] for b in blocks] == ["text", "table", "formula", "figure"], blocks
    assert blocks[2]["text"] == "x^{2}" and pages == 1 and leaks == 0
    doc = build_document(blocks, provenance(True, None, "ETEC", 2025, None),
                         "docling-mock", pages, leaks)
    assert doc["counts"] == {"pages": 1, "blocks": 4, "textBlocks": 1,
                             "tables": 1, "formulas": 1, "figures": 1,
                             "questions": 1, "rejected": 0,
                             "answerLeakLinesRemoved": 0}, doc["counts"]
    assert doc["questions"][0]["answerKey"] is None
    assert doc["questions"][0]["provenanceLabel"] == "Oficial"
    clean, removed = strip_answer_leaks("enunciado\nGabarito: b\nfim")
    assert removed == 1 and "Gabarito" not in clean
    print("self-test OK: docling-mock normalization, counts, provenance, "
          "answer-leak stripping")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Internal build-time exam PDF -> structured JSON "
                    "(Docling MIT / PyMuPDF AGPL tooling only, never shipped).")
    ap.add_argument("pdf", nargs="?", help="local official exam PDF (never downloaded)")
    ap.add_argument("--out", help="output JSON path (default: stdout)")
    ap.add_argument("--engine", choices=["auto", "docling", "pymupdf"],
                    default="auto")
    ap.add_argument("--ocr", action="store_true",
                    help="Docling OCR for image-only pages (needs docling)")
    ap.add_argument("--crop-figures", metavar="DIR",
                    help="PyMuPDF: crop figure bboxes to DIR (content-addressed PNG)")
    ap.add_argument("--dpi", type=int, default=220)
    ap.add_argument("--banca"), ap.add_argument("--year", type=int)
    ap.add_argument("--source-url", help="exact official URL the PDF came from")
    ap.add_argument("--unofficial", action="store_true",
                    help="mark output 'Não oficial · {source}' (requires --source-name)")
    ap.add_argument("--source-name")
    ap.add_argument("--expected-questions", type=int,
                    help="fail if parsed question count differs (exact counts)")
    ap.add_argument("--make-fixture", metavar="PATH",
                    help="write a tiny synthetic exam PDF and exit")
    ap.add_argument("--self-test", action="store_true",
                    help="run dependency-free unit checks and exit")
    args = ap.parse_args(argv)

    if args.self_test:
        return self_test()
    if args.make_fixture:
        print(make_fixture(Path(args.make_fixture)))
        return 0
    if not args.pdf:
        ap.error("pdf is required (or use --make-fixture / --self-test)")
    if re.match(r"https?://", args.pdf):
        ap.error("refusing to download: pass a local PDF obtained from the "
                 "official banca archive, record its URL with --source-url")
    pdf = Path(args.pdf)
    if not pdf.is_file():
        ap.error(f"not a file: {pdf}")
    try:
        prov = provenance(not args.unofficial, args.source_name,
                          args.banca, args.year, args.source_url)
    except ValueError as exc:
        ap.error(str(exc))

    crops = []
    try:
        if args.engine in ("auto", "docling"):
            try:
                blocks, pages, leaks = extract_docling(pdf, args.ocr)
                engine = "docling"
                if args.crop_figures:  # crops always via PyMuPDF interface
                    _, _, _, crops = extract_pymupdf(
                        pdf, args.crop_figures, args.dpi)
            except MissingDependency as exc:
                if args.engine == "docling":
                    print(f"error: {exc}", file=sys.stderr)
                    return 2
                print(f"warning: {exc} Falling back to PyMuPDF.",
                      file=sys.stderr)
                blocks, pages, leaks, crops = extract_pymupdf(
                    pdf, args.crop_figures, args.dpi)
                engine = "pymupdf (docling unavailable)"
        else:
            blocks, pages, leaks, crops = extract_pymupdf(
                pdf, args.crop_figures, args.dpi)
            engine = "pymupdf"
    except MissingDependency as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    doc = build_document(blocks, prov, engine, pages, leaks)
    doc["figureCrops"] = crops
    if (args.expected_questions is not None
            and doc["counts"]["questions"] != args.expected_questions):
        print(f"error: expected {args.expected_questions} questions, parsed "
              f"{doc['counts']['questions']} "
              f"(rejected {doc['counts']['rejected']}: {doc['rejected']})",
              file=sys.stderr)
        return 1
    payload = json.dumps(doc, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(payload + "\n", encoding="utf8")
        c = doc["counts"]
        print(f"{args.out}: engine={engine} pages={c['pages']} "
              f"blocks={c['blocks']} tables={c['tables']} "
              f"formulas={c['formulas']} figures={c['figures']} "
              f"questions={c['questions']} rejected={c['rejected']} "
              f"leaksRemoved={c['answerLeakLinesRemoved']} "
              f"crops={len(crops)} label={prov['label']}")
    else:
        print(payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
