#!/usr/bin/env python3
"""Hybrid extraction for scanned / image-page UPE booklets.

Pages with a usable text layer go through extract.py unchanged;
pages without one (full scans 2025-ssa3-dia1, 2026-ssa2-dia2;
image inserts in 2025-ssa2-dia2) are OCRed with RapidOCR and fed
through the same state machine. OCR drops most accents and all
emphasis; that limit is recorded in the row provenance, never
invented back. Figure regions on OCR pages are ink clusters
left after erasing OCR text boxes.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import extract as ex

MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))
CACHE = Path("/tmp/upe-work/ocr")
CACHE.mkdir(parents=True, exist_ok=True)
_engine = None


def ocr_page_lines(entry, page):
    global _engine
    cache = CACHE / f"{entry['key']}-p{page.number + 1:02d}.json"
    if cache.exists():
        data = json.load(open(cache))
    else:
        import pymupdf
        from rapidocr_onnxruntime import RapidOCR

        if _engine is None:
            _engine = RapidOCR()
        pix = page.get_pixmap(matrix=pymupdf.Matrix(3, 3))
        png = f"/tmp/upe-work/ocr-{entry['key']}-{page.number + 1}.png"
        pix.save(png)
        result, _ = _engine(png)
        scale = page.rect.width / pix.width
        lines = []
        for box, text, conf in result or []:
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            lines.append(
                {
                    "text": text,
                    "bbox": [
                        min(xs) * scale,
                        min(ys) * scale,
                        max(xs) * scale,
                        max(ys) * scale,
                    ],
                    "conf": conf,
                }
            )
        data = {"lines": lines, "page_rect": list(page.rect)}
        json.dump(data, open(cache, "w"), ensure_ascii=False)
        print(entry["key"], "ocr page", page.number + 1, len(lines), flush=True)
    items = []
    for line in data["lines"]:
        text = ex.clean(line["text"])
        # OCR spacing repairs: "1.Como", "a)texto", glued banners.
        text = __import__("re").sub(r"^(\d{1,2})\.(\S)", r"\1. \2", text)
        text = __import__("re").sub(r"^([a-eA-E])\)(\S)", r"\1) \2", text)
        glued = __import__("re").sub(r"[^A-Za-z]", "", text).upper()
        for phrase, spaced in (
            ("LINGUAGENSESUASTECNOLOGIAS", "LINGUAGENS E SUAS TECNOLOGIAS"),
            ("CIENCIASHUMANASESOCIAISAPLICADAS", "CIENCIAS HUMANAS E SOCIAIS APLICADAS"),
            ("CIENCIASDANATUREZAESUASTECNOLOGIAS", "CIENCIAS DA NATUREZA E SUAS TECNOLOGIAS"),
            ("MATEMATICAESUASTECNOLOGIAS", "MATEMATICA E SUAS TECNOLOGIAS"),
            ("PROPOSTADETEMAPARAAREDACAO", "PROPOSTA DE TEMA PARA A REDACAO"),
        ):
            if phrase in glued:
                text = spaced
                break
        if not text:
            continue
        items.append(
            {"kind": "line", "bbox": line["bbox"], "raw": text, "text": text, "fonts": ""}
        )
    items.sort(key=lambda it: (round(it["bbox"][1] / 8), it["bbox"][0]))
    return items


def ocr_visuals(entry, page):
    import cv2
    import numpy as np
    import pymupdf

    cache = CACHE / f"{entry['key']}-p{page.number + 1:02d}.json"
    if not cache.exists():
        return []
    data = json.load(open(cache))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(
        pix.height, pix.width, pix.n
    )
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    _, bw = cv2.threshold(gray, 180, 255, cv2.THRESH_BINARY_INV)
    scale = pix.width / page.rect.width
    for line in data["lines"]:
        x0, y0, x1, y1 = [int(v * scale) for v in line["bbox"]]
        cv2.rectangle(bw, (x0 - 4, y0 - 4), (x1 + 4, y1 + 4), 0, -1)
    bw[: int(40 * scale), :] = 0
    bw[int(745 * scale) :, :] = 0
    bw[:, : int(35 * scale)] = 0
    bw[:, int(555 * scale) :] = 0
    bw = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    contours, _ = cv2.findContours(bw, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    visuals = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if w > 70 and h > 45 and cv2.contourArea(contour) > 1500:
            bbox = [x / scale, y / scale, (x + w) / scale, (y + h) / scale]
            visuals.append(
                {"kind": "visual", "bbox": bbox, "bbox_raw": bbox, "source": "image"}
            )
    return visuals


def insert_synthetic_headers(entry, pages):
    """OCR drops some question headers. Walk the physical slot
    sequence; an a) block with no header for the wanted slot gets
    a synthetic header before the lines since the last e) block."""
    import re

    variant = entry.get("languageVariantRange")
    printed = list(range(1, entry["expected"] + 1))
    if variant:
        a, b = (int(x) for x in str(variant).split("-"))
        printed = (
            list(range(1, b + 1))
            + list(range(a, b + 1))
            + list(range(b + 1, entry["expected"] + 1))
        )
    flat = [
        (pno, i, item)
        for pno in sorted(pages)
        for i, item in enumerate(pages[pno])
    ]
    want = 0
    header_seen = False  # header seen, options not yet started
    boundary = -1
    prev_option = None
    prev_option_idx = -1
    inserts = []
    for idx, (pno, i, item) in enumerate(flat):
        if want >= len(printed):
            break
        raw = item["raw"].strip()
        header = re.match(r"^0*(\d{1,2})\.", raw)
        if (
            header
            and int(header.group(1)) == printed[want]
            and item["bbox"][0] <= 75
            and pno < 32
        ):
            want += 1
            header_seen = True
            continue
        option = re.match(r"^([a-eA-E])\)", raw)
        if option:
            letter = option.group(1).lower()
            if prev_option and letter <= prev_option and not header_seen:
                # Option sequence restarted with no header: a new
                # question began after the previous option line.
                boundary = prev_option_idx
            if header_seen and letter == "a":
                header_seen = False
                prev_option = letter
                prev_option_idx = idx
                continue
            prev_option = letter
            prev_option_idx = idx
        if re.match(r"^[aA]\)", raw) and not header_seen and pno < 32:
            upcoming = [
                re.match(r"^0*(\d{1,2})\.", flat[j][2]["raw"].strip())
                for j in range(idx + 1, min(idx + 60, len(flat)))
            ]
            if any(
                m and int(m.group(1)) == printed[want] for m in upcoming
            ):
                continue
            start = boundary + 1
            # Skip page headers/footers and banners at the boundary.
            while start < idx and (
                flat[start][2]["raw"].strip().startswith("SSA")
                or re.match(r"^(19DIA|1DIA|2DIA|29DIA|\d{1,2})$", flat[start][2]["raw"].strip())
                or "TECNOLOGIAS" in flat[start][2]["raw"].replace(" ", "")
                or flat[start][2]["raw"].strip().startswith("Questoes de")
            ):
                start += 1
            if start < idx:
                inserts.append((flat[start][0], flat[start][1], printed[want], flat[start][2]))
                want += 1
        if re.match(r"^[eE]\)", raw):
            boundary = idx
            header_seen = False
    for pno, i, num, cand in sorted(inserts, reverse=True):
        pages[pno].insert(
            i,
            {
                "kind": "line",
                "bbox": [42, cand["bbox"][1], 60, cand["bbox"][3]],
                "raw": f"{num}. Questao",
                "text": f"{num}. Questao",
                "fonts": "",
            },
        )
        print(entry["key"], "synthetic header", num, "page", pno, flush=True)
    return pages


def main(keys):
    import pymupdf

    for entry in MANIFEST:
        if entry["key"] not in keys:
            continue
        doc = pymupdf.open(Path("/tmp/upe-work") / entry["localFile"])
        ocr_pages = {
            pno
            for pno in range(1, len(doc) + 1)
            if len(doc[pno - 1].get_text().strip()) < 250
        }
        print(entry["key"], "ocr pages", sorted(ocr_pages), flush=True)
        orig_lines, orig_visuals = ex.page_lines, ex.page_visuals
        prepared = {}
        if not entry.get("textLayer", True):
            for pno in sorted(ocr_pages):
                prepared[pno] = ocr_page_lines(entry, doc[pno - 1])
            # synthetic headers poisoned resync; implicit split + header resync recover instead

        def page_lines(page, two_column=False, _entry=entry, _ocr=ocr_pages, _prep=prepared):
            if page.number + 1 in _prep:
                return _prep[page.number + 1]
            if page.number + 1 in _ocr:
                return ocr_page_lines(_entry, page)
            return orig_lines(page, two_column)

        def page_visuals(page, _entry=entry, _ocr=ocr_pages):
            if page.number + 1 in _ocr:
                return ocr_visuals(_entry, page)
            return orig_visuals(page)

        ex.page_lines, ex.page_visuals = page_lines, page_visuals
        try:
            result = ex.extract({**entry, "ocr": True})
        finally:
            ex.page_lines, ex.page_visuals = orig_lines, orig_visuals
        out = Path(f"/tmp/upe-work/extracted/{entry['key']}.json")
        json.dump(result, open(out, "w"), ensure_ascii=False)
        qs = result["questions"]
        bad = [
            (q["number"], q["variant"], sorted(q["options"]))
            for q in qs
            if len(q["options"]) != 5 or not q["prompt"].strip()
        ]
        print(entry["key"], len(qs), "bad", bad[:25], flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
