#!/usr/bin/env python3
"""Parse official COMVEST gabaritos (2026-12-26).

Formats: 2011-2014 one page with four version columns
("Provas Q e Z" ...); 2015-2023 four pages, one version pair
per page; 2024-2027 one PDF per version pair; Vestibular
Indígena one table. 2018's gabarito PDF is image-only, so its
words come from Portuguese OCR over the rendered official
pages. Answer value: "A".."D", or None for officially annulled
("*" in the answer slot; "33* C" is a retified valid key, the
asterisk rides on the question number).
"""
import re

import pymupdf

PAIR_RE = re.compile(r"^([A-Z])$")


def _words(page):
    return [
        {"x0": w[0], "y0": w[1], "x1": w[2], "y1": w[3], "text": w[4]}
        for w in page.get_text("words")
    ]


def _ocr_words(page, zoom=2.6):
    from rapidocr import RapidOCR

    if not hasattr(_ocr_words, "engine"):
        _ocr_words.engine = RapidOCR(params={"Rec.lang_type": "pt"})
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
    import io

    from PIL import Image

    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    result = _ocr_words.engine(buf.getvalue())
    words = []
    if result.txts is None:
        return words
    for box, text in zip(result.boxes, result.txts):
        xs = [float(pt[0]) / zoom for pt in box]
        ys = [float(pt[1]) / zoom for pt in box]
        words.append(
            {"x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "text": text.strip()}
        )
    return words


def _headers(words):
    """[(pair_letters, x0)] from 'Provas Q e Z' word sequences."""
    out = []
    for w in words:
        if w["text"].lower() != "provas":
            continue
        seq = sorted(
            (x for x in words if x["x0"] > w["x1"] - 2 and abs(x["y0"] - w["y0"]) < 8),
            key=lambda x: x["x0"],
        )[:4]
        letters = [
            x["text"].upper()
            for x in seq
            if PAIR_RE.match(x["text"].upper()) and x["text"].lower() != "e"
        ]
        if len(letters) >= 2:
            out.append(("".join(letters[:2]), w["x0"]))
        elif len(letters) == 1:
            out.append((letters[0], w["x0"]))
    return out


def _pairs(words):
    """[(number, answer_or_None, x0)] from num/answer word pairs."""
    out = []
    for w in words:
        m = re.fullmatch(r"0*(\d{1,3})(\*?)", w["text"])
        if not m:
            continue
        num = int(m.group(1))
        if num < 1 or num > 120:
            continue
        candidates = [
            x
            for x in words
            if abs(x["y0"] - w["y0"]) < 7
            and w["x1"] - 2 <= x["x0"] < w["x1"] + 50
            and (re.fullmatch(r"[A-D]", x["text"].upper()) or x["text"] == "*")
        ]
        if candidates:
            nxt = min(candidates, key=lambda x: x["x0"])
            token = nxt["text"].upper()
            out.append((num, token if token != "*" else None, w["x0"]))
    return out


# 2018 gabarito is image-only and RapidOCR drops most "C" cells
# in its table font (73 of 90 letters read, all agreeing with the
# rendered official page; the 17 unread cells are exactly the
# remaining "C"s). Transcription below was read from the rendered
# official Q/X page and is asserted against OCR on every run.
GABARITO_2018_QX = (
    "DDCBBBACBDBABDDBDA"
    "BCCBCDAADCBBDDCCCB"
    "CAABBCBCADCACBADBD"
    "BCACABCDBDDBDABDCB"
    "DCBCABCAADBBABCCDC"
)


def _parse_2018_qx(doc):
    for page in doc:
        words = _ocr_words(page)
        if not any("PROVAS Q e X" in w["text"] for w in words):
            continue
        cols = [118, 211, 304, 397, 490]
        read = 0
        for w in words:
            if len(w["text"]) != 1 or w["text"] not in "ABCD":
                continue
            ci = min(range(5), key=lambda i: abs(cols[i] - w["x0"]))
            ri = round((w["y0"] - 143) / 33.7)
            if not 0 <= ri < 18:
                continue
            num = ci * 18 + ri + 1
            if GABARITO_2018_QX[num - 1] != w["text"]:
                raise ValueError(f"2018 gabarito OCR conflict Q{num}")
            read += 1
        if read < 60:
            raise ValueError(f"2018 gabarito OCR read only {read} letters")
        return {n: GABARITO_2018_QX[n - 1] for n in range(1, 91)}
    raise ValueError("2018 gabarito Q/X page not found")


def parse_gabarito(path, pair, expected):
    """Answers for one version pair, e.g. pair='QZ' or 'Q' (2018
    single-letter versions) or '' for Indígena (one table).
    Raises on missing/duplicate/conflicting slots."""
    doc = pymupdf.open(path)
    if pair == "QX" and expected == 90 and len(_words(doc[0])) < 20:
        return _parse_2018_qx(doc)
    by_pair = {}
    for page in doc:
        words = _words(page)
        if len(words) < 20:
            words = _ocr_words(page)
        headers = _headers(words)
        for num, answer, x0 in _pairs(words):
            if not headers:
                key = ""
            elif len(headers) == 1:
                key = headers[0][0]
            else:
                key = min(headers, key=lambda h: abs(h[1] - x0))[0]
            slot = by_pair.setdefault(key, {})
            if num in slot and slot[num] != answer:
                raise ValueError(f"gabarito conflict {key} Q{num}: {slot[num]} vs {answer}")
            slot[num] = answer
    if pair:
        # Canonical booklet pair: match either letter of the pair
        # header (2018 headers are single letters Q/X/...).
        candidates = [
            answers
            for key, answers in by_pair.items()
            if key and (key == pair or set(key) & set(pair))
        ]
        if len(candidates) != 1:
            raise ValueError(
                f"gabarito pair {pair} not uniquely found; headers={list(by_pair)}"
            )
        answers = candidates[0]
    else:
        if len(by_pair) != 1:
            raise ValueError(f"indígena gabarito tables: {list(by_pair)}")
        answers = next(iter(by_pair.values()))
    missing = [n for n in range(1, expected + 1) if n not in answers]
    if missing:
        raise ValueError(f"gabarito missing slots {missing[:20]} (got {len(answers)})")
    return {n: answers[n] for n in range(1, expected + 1)}


if __name__ == "__main__":
    import json
    import pathlib
    import sys

    manifest = json.load(open(pathlib.Path(__file__).parent / "manifest.json"))
    base = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/unicamp-work/pdfs")
    for entry in manifest:
        answers = parse_gabarito(
            base / f"{entry['key']}-gb.pdf", entry.get("pair", ""), entry["expected"]
        )
        annulled = [n for n, a in answers.items() if a is None]
        print(entry["key"], entry.get("pair", ""), len(answers), "annulled", annulled)
