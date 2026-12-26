#!/usr/bin/env python3
"""Extract FUVEST 1ª fase booklets from official PDFs (2026-12-26).

Adapted from the ENEM pipeline (tools/enem-complete-2026-12-26):
two-column reading order, styled lines (bold/italic/underline
from font metadata + drawn rules), shared base texts, figure
regions (embedded images + vector clusters).

FUVEST specifics: question numbers are "{NN}" (2025+), "NN" alone
in a display font (2014+), or "NN <stem>" inline bold (<=2013);
alternatives are "a)".."e)" (<=2017) or "(A)".."(E)" (2018+);
word separators extract as \\x03 (2014/2015), ¬ (2026/2027) or
NBSP (2019/2020). 2005/2006 carry subject section headers.
2006 emphasis is unrecoverable (opaque Type3 subsets, flags 0);
2021's text layer is garbled Type3, so 2021 lines come from
Portuguese OCR (RapidOCR pt) over the rendered official pages,
with figure regions still from PDF geometry.
"""
import json
import re
import sys
from pathlib import Path

import pymupdf

SUP = str.maketrans("0123456789+-=()ni x", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ ˣ")
SUB = str.maketrans("0123456789+-=()aeoxn", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₙ")
SECTIONS = {
    "PORTUGUÊS": "portugues",
    "MATEMÁTICA": "matematica",
    "HISTÓRIA": "historia",
    "GEOGRAFIA": "geografia",
    "FÍSICA": "fisica",
    "QUÍMICA": "quimica",
    "INGLÊS": "ingles",
    "BIOLOGIA": "biologia",
    "LITERATURA": "literatura",
}


def clean(s):
    s = (
        s.replace("\x02", "-")
        .replace("\x04", "-")
        .replace("\x05", "–")
    )
    s = "".join(ch if ord(ch) >= 32 or ch in "\t" else " " for ch in s)
    s = (
        s.replace("\x03", " ")
        .replace("¬", " ")
        .replace("\xa0", " ")
        .replace("\u00ad", "")
        .replace("\u2010", "-")
        .replace("\uf02d", "-")
        .replace("\uf0b7", "•")
        .replace("\uf0a7", "§")
    )
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def span_style(span, underlines):
    font = span["font"].lower()
    flags = span["flags"]
    bold = "bold" in font or "black" in font or bool(flags & 16)
    italic = "italic" in font or "oblique" in font or bool(flags & 2)
    x0, y0, x1, y1 = span["bbox"]
    underline = any(
        abs(uy - y1) < 3 and ux0 < x1 - 2 and ux1 > x0 + 2 and (ux1 - ux0) > 8
        for ux0, uy, ux1 in underlines
    )
    return bold, italic, underline


def styled_line(line, underlines):
    spans = [s for s in line["spans"] if clean(s["text"]) or s["text"] in (" ", "\x03", "¬", "\xa0")]
    if not spans:
        return ""
    sizes = sorted(s["size"] for s in spans if clean(s["text"]))
    median = sizes[len(sizes) // 2] if sizes else 10
    out, cur, buf = [], None, ""

    def flush():
        nonlocal buf, cur
        if not buf:
            return
        text = buf
        if cur:
            b, i, u = cur
            core = text.strip()
            if core:
                lead = " " if text[:1].isspace() else ""
                trail = " " if text[-1:].isspace() else ""
                if b and i:
                    core = f"***{core}***"
                elif b:
                    core = f"**{core}**"
                elif i:
                    core = f"*{core}*"
                if u:
                    core = f"<u>{core}</u>"
                text = lead + core + trail
        out.append(text)
        buf = ""

    prev_span = None
    for s in spans:
        text = clean(s["text"])
        if (
            prev_span is not None
            and text
            and clean(prev_span["text"])
            and s["bbox"][0] - prev_span["bbox"][2] > 1.5
            and not text[:1].isspace()
        ):
            text = " " + text
        prev_span = s
        if s["text"] in (" ", "\x03", "¬", "\xa0"):
            text = " "
        elif text and s["text"][:1] in (" ", "\x03", "¬", "\xa0"):
            text = " " + text
        if text.strip() and s["text"][-1:] in (" ", "\x03", "¬", "\xa0"):
            text = text + " "
        if s["size"] < median * 0.82 and text.strip():
            bases = [x["origin"][1] for x in spans if x["size"] >= median * 0.9]
            if bases:
                base = min(bases, key=lambda y: abs(y - s["origin"][1]))
                if s["origin"][1] < base - 2:
                    text = text.translate(SUP)
                elif s["origin"][1] > base + 2:
                    text = text.translate(SUB)
        style = span_style(s, underlines)
        if cur is None or style == cur:
            cur = style
            buf += text
        else:
            flush()
            cur = style
            buf = text
    flush()
    return clean("".join(out))


HEADER_PATTERNS = [
    re.compile(r"^Concurso Vestibular FUVEST", re.I),
    re.compile(r"^CONCURSO VESTIBULAR FUVEST", re.I),
    re.compile(r"^PAG \d+/\d+", re.I),
    re.compile(r"^FUVEST \d{4}$"),
    re.compile(r"^[VKQXZ]\d?$"),
    re.compile(r"^Caderno Reserva", re.I),
    re.compile(r"^#{3,}$"),
    re.compile(r"^\d{10,}$"),
]


def page_lines(page):
    underlines = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height < 1.2 and r.width > 8:
            underlines.append((r.x0, (r.y0 + r.y1) / 2, r.x1))
    lines = []
    scale = page.rect.width / 595.0
    for block_no, block in enumerate(page.get_text("dict")["blocks"]):
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            raw = clean("".join(s["text"] for s in line["spans"]))
            if not raw:
                continue
            maxsize = max(s["size"] for s in line["spans"])
            if maxsize < 6.5:
                continue
            if any(p.search(raw) for p in HEADER_PATTERNS):
                continue
            x0, y0, x1, y1 = [v / scale for v in line["bbox"]]
            if y0 < 38 and not re.fullmatch(r"\{\d{1,3}\}|\d{1,3}", raw):
                continue  # running header zone
            if y0 > 790:
                continue  # footer zone
            lines.append(
                {
                    "kind": "line",
                    "block": block_no,
                    "bbox": (x0, y0, x1, y1),
                    "raw": raw,
                    "text": styled_line(line, underlines),
                    "fonts": " ".join(s["font"] for s in line["spans"]),
                    "size": maxsize,
                    "first_font": line["spans"][0]["font"],
                }
            )
    return lines


def page_visuals(page):
    scale = page.rect.width / 595.0
    visuals = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] == 1:
            x0, y0, x1, y1 = block["bbox"]
            if x1 - x0 > 25 and y1 - y0 > 12 and y0 / scale > 40:
                visuals.append(
                    {
                        "kind": "visual",
                        "bbox": tuple(v / scale for v in block["bbox"]),
                        "bbox_raw": block["bbox"],
                        "source": "image",
                    }
                )
    drawings = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.y0 < 40 or r.width < 3 or r.height < 3:
            continue
        if r.height < 4 and r.width > 25:
            continue
        if r.width > 500 and r.height > 650:
            continue
        drawings.append(r)
    clusters = []
    for r in drawings:
        placed = False
        for c in clusters:
            if r.intersects(pymupdf.Rect(c.x0 - 8, c.y0 - 8, c.x1 + 8, c.y1 + 8)):
                c.include_rect(r)
                placed = True
                break
        if not placed:
            clusters.append(pymupdf.Rect(r))
    changed = True
    while changed:
        changed = False
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                if clusters[i].intersects(
                    pymupdf.Rect(clusters[j].x0 - 8, clusters[j].y0 - 8, clusters[j].x1 + 8, clusters[j].y1 + 8)
                ):
                    clusters[i].include_rect(clusters[j])
                    del clusters[j]
                    changed = True
                    break
            if changed:
                break
    for c in clusters:
        if c.width > 45 and c.height > 28:
            visuals.append(
                {
                    "kind": "visual",
                    "bbox": (c.x0 / scale, c.y0 / scale, c.x1 / scale, c.y1 / scale),
                    "bbox_raw": (c.x0, c.y0, c.x1, c.y1),
                    "source": "vector",
                }
            )
    visuals.sort(key=lambda v: -(v["bbox"][2] - v["bbox"][0]) * (v["bbox"][3] - v["bbox"][1]))
    kept = []
    for v in visuals:
        r = pymupdf.Rect(v["bbox"])
        area = r.width * r.height
        if any((r & pymupdf.Rect(k["bbox"])).get_area() > 0.82 * area for k in kept):
            continue
        kept.append(v)
    return kept


def order_items(items):
    """PDF block order is the booklet reading order (verified on
    2005/2010/2014/2017 pages where spatial column sorting
    interleaves questions around figures). Lines keep block
    order; same-baseline fragments merge; visuals insert before
    the first line below them in their column."""
    lines = [it for it in items if it["kind"] == "line"]
    visuals = [it for it in items if it["kind"] == "visual"]
    merged = []
    for it in lines:
        if (
            merged
            and merged[-1].get("block") == it.get("block")
            and (it.get("block") or 0) >= 0
            and abs(merged[-1]["bbox"][1] - it["bbox"][1]) < 3
            and it["bbox"][0] >= merged[-1]["bbox"][0]
        ):
            prev = merged[-1]
            prev["raw"] = (prev["raw"] + " " + it["raw"]).strip()
            prev["text"] = (prev["text"] + " " + it["text"]).strip()
            prev["bbox"] = (
                min(prev["bbox"][0], it["bbox"][0]),
                min(prev["bbox"][1], it["bbox"][1]),
                max(prev["bbox"][2], it["bbox"][2]),
                max(prev["bbox"][3], it["bbox"][3]),
            )
            prev["fonts"] += " " + it["fonts"]
            prev["size"] = max(prev["size"], it["size"])
        else:
            merged.append(dict(it))
    out = []
    pending = sorted(visuals, key=lambda v: (v["bbox"][1], v["bbox"][0]))
    for it in merged:
        still = []
        for v in pending:
            same_col = (v["bbox"][0] + v["bbox"][2]) / 2 < 300
            line_col = (it["bbox"][0] + it["bbox"][2]) / 2 < 300
            if same_col == line_col and it["bbox"][1] > v["bbox"][3] - 6:
                out.append(v)
            else:
                still.append(v)
        pending = still
        out.append(it)
    out.extend(pending)
    return out


def ocr_lines(page, zoom=2.6):
    """2021 only: Portuguese OCR lines with PDF-point bboxes."""
    from rapidocr import RapidOCR

    if not hasattr(ocr_lines, "engine"):
        ocr_lines.engine = RapidOCR(params={"Rec.lang_type": "pt"})
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
    import io

    from PIL import Image

    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    result = ocr_lines.engine(buf.getvalue())
    lines = []
    if result.txts is None:
        return lines
    for box, text in zip(result.boxes, result.txts):
        raw = clean(text)
        if not raw:
            continue
        if any(p.search(raw) for p in HEADER_PATTERNS):
            continue
        xs = [float(pt[0]) / zoom for pt in box]
        ys = [float(pt[1]) / zoom for pt in box]
        bbox = (min(xs), min(ys), max(xs), max(ys))
        if bbox[1] < 38 and not re.fullmatch(r"\d{1,3}", raw):
            continue
        if bbox[1] > 790:
            continue
        lines.append(
            {
                "kind": "line",
                "bbox": bbox,
                "raw": raw,
                "text": raw,
                "fonts": "OCR",
                "size": bbox[3] - bbox[1],
                "first_font": "OCR",
            }
        )
    return lines


def join_lines(lines):
    out = []
    for entry in lines:
        text = (entry["text"] if isinstance(entry, dict) else entry).strip()
        if not text:
            continue
        if out and out[-1].endswith("-") and text[:1].islower():
            out[-1] = out[-1][:-1] + text
        elif out and not out[-1].endswith(("\n\n", ":")) and len(out[-1]) > 55 and text[:1].islower():
            out[-1] += " " + text
        else:
            out.append(text)
    return "\n".join(out).strip()


SHARED_RE = re.compile(
    r"(?:texto|textos|charge|cartum|imagem|imagens|quadrinhos|canção|poema|trecho)"
    r"[^.]{0,60}?para (?:responder )?(?:às|as|a) quest(?:ões|ão) (?:de )?(\d{1,3})(?:\s*(?:a|e|à)\s*(\d{1,3}))?",
    re.I,
)
SHARED_RE2 = re.compile(
    r"responder às questões (?:de )?(\d{1,3})(?:\s*(?:a|e|à)\s*(\d{1,3}))?",
    re.I,
)


def question_start(item, expected):
    """(number, rest_text) if item starts the expected question."""
    raw = item["raw"]
    x0 = item["bbox"][0]
    at_column = x0 < 90 or 280 < x0 < 405
    m = re.fullmatch(r"\{0*(\d{1,3})\}", raw)
    if m and int(m.group(1)) == expected:
        return expected, ""
    m = re.fullmatch(r"0*(\d{1,3})", raw)
    if m and int(m.group(1)) == expected and at_column:
        # Display number alone: bold/black or larger than body,
        # or OCR (2021 numbers are large; size is bbox height).
        if (
            "bold" in item["fonts"].lower()
            or "black" in item["fonts"].lower()
            or item["size"] >= 11
            or item["fonts"] == "OCR"
        ):
            return expected, ""
    m = re.match(r"^0*(\d{1,3})\s+(.+)$", raw)
    if m and int(m.group(1)) == expected and at_column:
        # Inline number: stem starts in the same line. Require a
        # plausible stem start (letter/quote) to avoid table rows.
        if re.match(r"^[A-ZÀ-Úa-zà-ú“\"'(\-–—•·*0-9]", m.group(2)) and (
            "bold" in item["first_font"].lower()
            or "black" in item["first_font"].lower()
            or item["size"] >= 10.5
            or item["fonts"] == "OCR"
        ):
            rest = re.sub(r"^\*{0,2}0*\d{1,3}\*{0,2}\s+", "", item["text"])
            return expected, rest
    return None


def alt_letter(item):
    raw = item["raw"]
    m = re.match(r"^\(([A-E])\)\s*", raw)
    if m:
        return m.group(1)
    m = re.match(r"^([a-e])\)\s*", raw)
    if m:
        return m.group(1).upper()
    return None


def strip_alt(text, letter):
    text = re.sub(rf"^\({letter}\)\s*", "", text)
    text = re.sub(rf"^{letter.lower()}\)\s*", "", text)
    text = re.sub(rf"^\*\*\({letter}\)\*\*\s*", "", text)
    text = re.sub(rf"^\*\*{letter.lower()}\)\*\*\s*", "", text)
    return text.strip()


OCR_CACHE_PATH = Path("/tmp/fuvest-work/ocr-cache.json")


def ocr_cached(year, pno, page):
    try:
        cache = json.load(open(OCR_CACHE_PATH))
    except Exception:
        cache = {}
    key = f"{year}-{pno}"
    if key in cache:
        return [dict(it, bbox=tuple(it["bbox"])) for it in cache[key]]
    lines = ocr_lines(page)
    cache[key] = lines
    OCR_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    json.dump(cache, open(OCR_CACHE_PATH, "w"), ensure_ascii=False)
    return lines


def extract(path, year, expected):
    doc = pymupdf.open(path)
    questions = []
    shared = None
    current = None
    section = None
    next_number = 1
    marker_counter = 0

    def finish():
        nonlocal current
        if current:
            questions.append(current)
            current = None

    for pno, page in enumerate(doc, 1):
        if pno == 1:
            continue  # cover + instructions
        if year == 2021:
            lines = ocr_cached(year, pno, page)
            for i, it in enumerate(lines):
                it["block"] = 10000 + i
            # OCR detection order is not reading order. Booklet
            # flow is by horizontal bands (question rows across
            # the two columns), left column then right in each
            # band; bands start at question-number markers.
            marker_ys = sorted(
                it["bbox"][1]
                for it in lines
                if re.fullmatch(r"0*\d{1,3}", it["raw"])
                and next_number <= int(it["raw"]) <= next_number + 8
                and (it["bbox"][0] < 60 or 290 < it["bbox"][0] < 330)
                and it["bbox"][3] - it["bbox"][1] >= 12
            )
            bands = []
            for y in marker_ys:
                if not bands or y - bands[-1] > 60:
                    bands.append(y)

            def band_of(it):
                band = -1
                for i, start in enumerate(bands):
                    if it["bbox"][1] + 10 >= start:
                        band = i
                return band

            def column_key(it):
                return (
                    0 if (it["bbox"][0] + it["bbox"][2]) / 2 < 297 else 1,
                    it["bbox"][1],
                    it["bbox"][0],
                )

            marker_numbers = [
                int(it["raw"])
                for it in sorted(lines, key=column_key)
                if re.fullmatch(r"0*\d{1,3}", it["raw"])
                and next_number <= int(it["raw"]) <= next_number + 8
                and (it["bbox"][0] < 60 or 290 < it["bbox"][0] < 330)
                and it["bbox"][3] - it["bbox"][1] >= 12
            ]
            if marker_numbers == sorted(marker_numbers):
                lines.sort(key=column_key)
            else:
                lines.sort(
                    key=lambda it: (
                        band_of(it),
                        0 if (it["bbox"][0] + it["bbox"][2]) / 2 < 297 else 1,
                        it["bbox"][1],
                        it["bbox"][0],
                    )
                )
        elif year == 2018:
            # Question numbers are digit images in 2018. Their
            # clusters (90 total, PDF block order = booklet order)
            # are the markers; numbering is sequential, so no OCR
            # guess is involved. Text layer stays primary.
            lines = page_lines(page)
            clusters = []
            for block in page.get_text("dict")["blocks"]:
                if block["type"] != 1:
                    continue
                x0, y0, x1, y1 = block["bbox"]
                if (
                    x1 - x0 <= 14
                    and y1 - y0 <= 16
                    and y0 > 35
                    and (25 <= x0 <= 55 or 300 <= x0 <= 330)
                ):
                    if clusters and abs(y0 - clusters[-1][1]) < 5 and x0 - clusters[-1][2] < 12:
                        c = clusters[-1]
                        clusters[-1] = (c[0], min(c[1], y0), x1, max(c[3], y1))
                    else:
                        clusters.append((x0, y0, x1, y1))
            for bbox in clusters:
                marker_counter += 1
                lines.append(
                    {
                        "kind": "line",
                        "block": -marker_counter,
                        "bbox": bbox,
                        "raw": f"{marker_counter:02d}",
                        "text": f"{marker_counter:02d}",
                        "fonts": "OCR",
                        "size": 12,
                        "first_font": "OCR",
                    }
                )
            # Insert each marker before the first text line below
            # it in its column, preserving PDF block order.
            markers = [it for it in lines if (it.get("block") or 0) < 0]
            body = [it for it in lines if (it.get("block") or 0) >= 0]
            lines = []
            for it in body:
                for m in list(markers):
                    same_col = (m["bbox"][0] < 300) == (it["bbox"][0] < 300)
                    if same_col and it["bbox"][1] > m["bbox"][3] - 4:
                        lines.append(m)
                        markers.remove(m)
                lines.append(it)
            lines.extend(markers)
        else:
            lines = page_lines(page)
        items = order_items(lines + page_visuals(page))
        for item in items:
            if item["kind"] == "visual":
                target = shared if shared and not current else current
                if target is not None and not any(
                    v["page"] == pno and v["bbox"] == item["bbox"] for v in target["visuals"]
                ):
                    target["visuals"].append(
                        {
                            "page": pno,
                            "bbox": item["bbox"],
                            "source": item["source"],
                            "after_lines": len(target["lines"]),
                            "after_option": target.get("current_option") if target is current else None,
                        }
                    )
                continue
            raw = item["raw"]
            if raw.upper() in SECTIONS and len(raw) < 20:
                section = SECTIONS[raw.upper()]
                continue
            m = SHARED_RE.search(raw) or SHARED_RE2.search(raw)
            if m and int(m.group(1)) == next_number and len(raw) < 110:
                finish()
                shared = {
                    "from": int(m.group(1)),
                    "to": int(m.group(2) or m.group(1)),
                    "lines": [],
                    "visuals": [],
                    "heading": item["text"],
                }
                continue
            start = question_start(item, next_number) if next_number <= expected else None
            if start:
                finish()
                num, rest = start
                current = {
                    "number": num,
                    "page": pno,
                    "section": section,
                    "lines": [],
                    "options": {},
                    "visuals": [],
                    "shared": shared if shared and shared["from"] <= num <= shared["to"] else None,
                }
                if rest:
                    current["lines"].append({"text": rest, "page": pno, "bbox": item["bbox"]})
                if shared and num >= shared["to"]:
                    shared = None
                next_number += 1
                continue
            if current is None:
                if shared is not None:
                    shared["lines"].append({"text": item["text"], "page": pno, "bbox": item["bbox"]})
                continue
            # Multi-marker line: "a) b) c) d) e)" (graphic options
            # in a row) or "(A) (D)" (grid row). Split into markers.
            markers = re.findall(r"\(([A-E])\)|(?<![A-Za-z])([a-e])\)", raw)
            marker_letters = [a or b.upper() for a, b in markers]
            if (
                len(marker_letters) >= 2
                and len(raw) <= 30
                and all(l not in current["options"] for l in marker_letters)
            ):
                for l in marker_letters:
                    current["options"][l] = []
                    current.setdefault("option_positions", {})[l] = {
                        "page": pno,
                        "bbox": item["bbox"],
                    }
                current["current_option"] = marker_letters[-1]
                continue
            letter = alt_letter(item)
            want = "ABCDE"[len(current["options"])] if len(current["options"]) < 5 else None
            # Graphic grids print markers out of order ((A) (D) /
            # (B) (E) / (C)); an exact-marker line for a missing
            # letter opens that option.
            exact_marker = bool(re.fullmatch(r"\([A-E]\)|[a-e]\)", raw))
            if letter and (letter == want or (exact_marker and letter not in current["options"])):
                text = strip_alt(item["text"], letter)
                current["options"][letter] = (
                    [{"text": text, "page": pno, "bbox": item["bbox"]}] if text else []
                )
                current.setdefault("option_positions", {})[letter] = {
                    "page": pno,
                    "bbox": item["bbox"],
                }
                current["current_option"] = letter
            elif current.get("current_option"):
                current["options"][current["current_option"]].append(
                    {"text": item["text"], "page": pno, "bbox": item["bbox"]}
                )
            else:
                current["lines"].append({"text": item["text"], "page": pno, "bbox": item["bbox"]})
    finish()
    for q in questions:
        q.pop("current_option", None)
        q["prompt"] = join_lines(q["lines"])
        q["option_lines"] = q["options"]
        q["options"] = {k: join_lines(v) for k, v in q["options"].items()}
        if q.get("shared"):
            q["shared"] = {
                "from": q["shared"]["from"],
                "to": q["shared"]["to"],
                "heading": q["shared"]["heading"],
                "text": join_lines(q["shared"]["lines"]),
                "lines": q["shared"]["lines"],
                "visuals": q["shared"]["visuals"],
            }
    return {"year": year, "pages": len(doc), "questions": questions}


if __name__ == "__main__":
    manifest = {e["year"]: e for e in json.load(open(Path(__file__).parent / "manifest.json"))}
    years = [int(a) for a in sys.argv[1:]] or sorted(manifest)
    outdir = Path("/tmp/fuvest-work/extracted")
    outdir.mkdir(parents=True, exist_ok=True)
    for year in years:
        entry = manifest[year]
        data = extract(f"/tmp/fuvest-work/pdfs/{year}-pv.pdf", year, entry["expected"])
        (outdir / f"{year}.json").write_text(json.dumps(data, ensure_ascii=False))
        qs = data["questions"]
        bad = [(q["number"], sorted(q["options"])) for q in qs if len(q["options"]) != 5]
        print(
            f"{year}: {len(qs)}/{entry['expected']} questions, "
            f"{sum(len(q['options']) == 5 for q in qs)} with 5 options, "
            f"{sum(bool(q['visuals']) for q in qs)} with visuals, "
            f"{sum(bool(q['shared']) for q in qs)} shared, bad={bad[:12]}"
        )
