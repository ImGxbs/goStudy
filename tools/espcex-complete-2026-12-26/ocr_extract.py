#!/usr/bin/env python3
"""Convert OCR line JSON (2023/2024 scanned booklets) into the
extracted-question schema by feeding OCR lines through the
same state machine as text booklets. Emphasis is not
recoverable from scans and is never invented."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import extract as ex

MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))


def ocr_lines(year, pno):
    path = Path(f"/tmp/espcex-work/ocr/{year}-p{pno:02d}.json")
    if not path.exists():
        return []
    data = json.load(open(path))
    lines = []
    for l in data["lines"]:
        text = ex.clean(l["text"])
        if not text:
            continue
        # OCR marker variants: [A] often read as (A), A), [A), etc.
        text = re.sub(r"(?<![A-Za-z])[\(\[]\s*([A-Ea-e])\s*[\)\]]", lambda m: f"[{m.group(1).upper()}]", text)
        text = re.sub(r"^\[[03]\]\s*", "[E] ", text)
        text = re.sub(r"^\[0\]\s*", "[D] ", text)
        text = re.sub(r"^\(\[([A-E])\]", r"[\1]", text)
        lines.append({
            "kind": "line",
            "bbox": l["bbox_pt"],
            "raw": text,
            "text": text,
            "fonts": "",
        })
    lines.sort(key=lambda it: (round(it["bbox"][1] / 8), it["bbox"][0]))
    return lines


def ocr_visuals(year, page):
    """Figure regions on a scanned page: ink clusters left after
    erasing OCR text boxes and the page frame."""
    import cv2
    import numpy as np
    import pymupdf

    path = Path(f"/tmp/espcex-work/ocr/{year}-p{page.number + 1:02d}.json")
    if not path.exists():
        return []
    ocr = json.load(open(path))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    _, bw = cv2.threshold(gray, 180, 255, cv2.THRESH_BINARY_INV)
    scale = pix.width / ocr["page_rect_pt"][2]
    for l in ocr["lines"]:
        x0, y0, x1, y1 = [int(v * scale) for v in l["bbox_pt"]]
        cv2.rectangle(bw, (x0 - 4, y0 - 4), (x1 + 4, y1 + 4), 0, -1)
    bw[: int(45 * scale), :] = 0
    bw[int(750 * scale) :, :] = 0
    bw[:, : int(45 * scale)] = 0
    bw[:, int(536 * scale) :] = 0
    bw = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    cnts, _ = cv2.findContours(bw, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    visuals = []
    for c in cnts:
        x, y, w, h = cv2.boundingRect(c)
        if w > 70 and h > 45 and cv2.contourArea(c) > 1500:
            bbox = [x / scale, y / scale, (x + w) / scale, (y + h) / scale]
            visuals.append(
                {"kind": "visual", "bbox": bbox, "bbox_raw": bbox, "source": "image"}
            )
    return visuals


def insert_missing_headers(entry):
    """OCR drops/misreads bare question numbers. Assign headers
    sequentially: a large bare digit at the margin is the next
    header (digit may be misread); an [A] option block after a
    completed question with no header gets a synthetic number
    before its stem."""
    year = entry["year"]
    start, end = entry["pageRange"]
    pages = {pno: ocr_lines(year, pno) for pno in range(start, end + 1)}
    flat = [(pno, i, l) for pno in range(start, end + 1) for i, l in enumerate(pages[pno])]
    want = 1
    header_seen = False
    seen_e = False
    options_seen = set()
    inserts = []

    def stem_start_before(idx):
        j = idx - 1
        start_idx = idx
        while j >= 0:
            cand = flat[j][2]
            if re.match(r"^\[[A-E]\]", cand["raw"]):
                break
            if len(cand["raw"]) < 15 and cand["bbox"][0] >= 60:
                break
            if re.match(r"^\S{1,2}$", cand["raw"]) and cand["bbox"][0] < 70:
                break
            start_idx = j
            if cand["bbox"][0] >= 60 and len(cand["raw"]) > 25:
                break
            j -= 1
        return start_idx

    for idx, (pno, i, l) in enumerate(flat):
        raw = l["raw"]
        bare = re.match(r"^(\d{1,2}|D|\S)$", raw)
        digit = int(raw) if raw.isdigit() else None
        if (
            bare
            and l["bbox"][0] < 70
            and want <= entry["expected"]
            and (l["bbox"][3] - l["bbox"][1] >= 17 or digit in (want, want + 1))
        ):
            if digit == want + 1 and not header_seen and seen_e:
                # Real next header; current question lost its own.
                pass
            else:
                l["raw"] = l["text"] = str(want)
                want += 1
                header_seen = True
                seen_e = False
                options_seen = set()
                continue
        m_opt = re.match(r"^\[([A-E])\]", raw)
        if m_opt:
            options_seen.add(m_opt.group(1))
        if re.match(r"^\[E\]", raw):
            seen_e = True
        if re.match(r"^\[A\]", raw) and not header_seen and (seen_e or len(options_seen) >= 3 or want == 1):
            sidx = stem_start_before(idx)
            if sidx < idx:
                cand = flat[sidx][2]
                inserts.append((flat[sidx][0], flat[sidx][1], want, cand))
                want += 1
                header_seen = True
                seen_e = False
                options_seen = {"A"}
        if re.match(r"^\[A\]", raw) and header_seen:
            header_seen = False
    for pno, i, num, cand in sorted(inserts, reverse=True):
        pages[pno].insert(i, {
            "kind": "line",
            "bbox": [54, cand["bbox"][1], 67, cand["bbox"][3]],
            "raw": str(num),
            "text": str(num),
            "fonts": "",
        })
        print(entry["key"], "synthetic header", num, "page", pno)
    return pages


def main(keys):
    for entry in MANIFEST:
        if entry["key"] not in keys:
            continue
        year = entry["year"]
        offset = 0 if entry["suffix"] == "1dia" else 24
        orig_lines, orig_visuals = ex.page_lines, ex.page_visuals
        pages = insert_missing_headers(entry)
        ex.page_lines = lambda page, two_column=False, _p=pages: _p.get(page.number + 1, [])
        ex.page_visuals = lambda page, _y=year: ocr_visuals(_y, page)
        try:
            result = ex.extract(entry)
        finally:
            ex.page_lines, ex.page_visuals = orig_lines, orig_visuals
        out = Path(f"/tmp/espcex-work/extracted/{entry['key']}.json")
        out.parent.mkdir(parents=True, exist_ok=True)
        json.dump(result, open(out, "w"), ensure_ascii=False)
        qs = result["questions"]
        bad = [(q["number"], sorted(q["options"])) for q in qs if len(q["options"]) != 5]
        print(entry["key"], f"{len(qs)}/{entry['expected']}", "bad", bad[:20])


if __name__ == "__main__":
    main(sys.argv[1:])
